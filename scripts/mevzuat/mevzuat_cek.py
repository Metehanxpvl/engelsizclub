"""mevzuat.gov.tr'deki güncel metinleri madde madde Supabase'e yazar.

Belge listesi: public.mevzuat_belge (kod, tur, mevzuat_no, tertip, url)
Maddeler:      public.mevzuat_madde (belge_kod, sira, madde, metin, metin_md5)

Metin olduğu gibi saklanır; yapay zekâ veya özet yoktur. Eksik gelen sayfa
eldeki sağlam metnin üzerine yazılmaz. Site cevap vermezse zorlanmaz, hata
raporlanır.
"""
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

from bs4 import BeautifulSoup

UA = "EngelsizClub-MevzuatArsivi/1.0 (+https://engelsizclub.com)"
BLOK = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "tr"]

MADDE = re.compile(
    r"^(?P<tip>(?:EK|GEÇİCİ|MÜKERRER|Ek|Geçici|Mükerrer)\s+)?"
    r"(?:MADDE|Madde)\s+(?P<no>\d+(?:\s?/\s?[A-ZÇĞİÖŞÜ0-9]+)?)\s*"
    r"(?:(?:\(\d+\)|\[\d+\])\s*)*(?:[-‒–—:.]|(?=\())"
)
# Tebliğlerdeki numaralı bölüm başlıkları: "2.4.4.F-1 - ...", "1.3. ...", "II. ..."
BOLUM = re.compile(
    r"^(?P<no>[1-9]\d?(?:\.[1-9]\d?){1,5}(?:\.[A-ZÇĞİÖŞÜ])?(?:-\d+)?|"
    r"(?:[IVX]{1,5}/)?[A-ZÇĞİÖŞÜ](?:/\d+)?(?=[.)-])|[IVX]{1,5}(?=[.)-]))"
    r"\s*[.)\-–—]*\s+(?P<ad>\S.{2,180})$"
)
ISLENEMEYEN = re.compile(r"(İŞLENEMEYEN|İşlenemeyen)\s+(HÜKÜMLER|Hükümler)")
DEGISIKLIK_LISTESI = re.compile(
    r"(YÜRÜRLÜĞE GİRİŞ TARİH|Yürürlüğe Giriş Tarih|^Değiştiren (Kanun|KHK|Mevzuat).*\|)"
)
EK_LISTE = re.compile(r"^\(?[IVX]{1,4}\)?\s+SAYILI\s+(LİSTE|CETVEL|TARİFE)")
ICINDEKILER = re.compile(r"\.{2,}\s*\d+$")
YURUTME = re.compile(r"\b([Kk]anun|[Kk]ararname|[Yy]önetmelik|[Tt]ebliğ)\w*\b.{0,120}\byürütür\b", re.S)


def temiz(s):
    return re.sub(r"\s+", " ", s.replace("\xa0", " ").replace("\xad", "")).strip()


def satirlar(html):
    soup = BeautifulSoup(html, "html.parser")
    for t in soup(["script", "style", "head"]):
        t.decompose()
    out = []
    for el in soup.find_all(BLOK):
        # İçinde başka blok varsa metni o bloklar verir (sayfa düzeni tabloları).
        if el.name == "tr":
            if el.find("table"):
                continue
            ic = [temiz(c.get_text(" ")) for c in el.find_all(["td", "th"])]
            if len([c for c in ic if c]) < 2:
                continue  # tek hücreli satır: paragrafları ayrıca gelir
            s = " | ".join(c for c in ic if c)
        else:
            tr = el.find_parent("tr")
            if tr is not None and not tr.find("table"):
                dolu = [c for c in tr.find_all(["td", "th"]) if temiz(c.get_text())]
                if len(dolu) >= 2:
                    continue  # satır olarak yazıldı
            if el.find(BLOK):
                continue
            s = temiz(el.get_text(""))
        if s:
            out.append(s)
    return out


def baslik_mi(s):
    """Maddeden önceki kısa kenar başlığı mı ("Tanımlar ve kısaltmalar")."""
    return len(s) < 130 and "|" not in s and not re.search(r"[.;,]$", s) and not re.match(
        r"^(\(?\d+\)|[a-zçğıöşü]{1,2}\)|-)", s
    )


def maddelere_bol(rows):
    madde_sayisi = sum(1 for s in rows if MADDE.match(s))
    kalip = MADDE if madde_sayisi >= 3 else BOLUM
    parcalar = [["Başlangıç", []]]
    ek = ust = harf = ""
    for s in rows:
        if EK_LISTE.match(s) and len(s) < 200 and kalip is MADDE:
            ek = ""
            parcalar.append([s, [s]])
            continue
        if ISLENEMEYEN.search(s) and len(s) < 400 and "|" not in s:
            ek = "Kanuna işlenemeyen hükümler – "
            parcalar.append([ek.strip(" –"), [s]])
            continue
        if DEGISIKLIK_LISTESI.search(s) and len(s) < 400 and ek != "Değişiklik listesi – ":
            ek = "Değişiklik listesi – "
            parcalar.append(["Değişiklik listesi", [s]])
            continue
        m = kalip.match(s) if ek != "Değişiklik listesi – " else None
        if m and kalip is BOLUM:
            no = m.group("no")
            if ICINDEKILER.search(s):
                m = None
            elif re.fullmatch(r"[IVX]+", no) and not (no == "I" and harf == "H"):
                ust, harf = no, ""
            elif no[0].isalpha():
                if ust:
                    harf = no
                else:
                    m = None  # bölüm başlığı değil, metin içi A) B) sıralaması
        if m:
            if kalip is MADDE:
                tip = (m.group("tip") or "").strip()
                tip = {"g": "Geçici ", "e": "Ek ", "m": "Mükerrer "}.get(tip[:1].lower(), "")
                no = re.sub(r"\s", "", m.group("no"))
                ad = f"{ek}{tip}Madde {no}"
                # Kenar başlığını yeni maddeye taşı
                onceki = parcalar[-1][1]
                tasinan = []
                if len(onceki) > 1 and baslik_mi(onceki[-1]):
                    tasinan = [onceki.pop()]
                parcalar.append([ad, tasinan + [s]])
            else:
                yol = "/".join(x for x in (ust, harf) if x)
                no = m.group("no")
                no = f"{yol} {no}".strip() if no[0].isdigit() else yol
                parcalar.append([f"{no} {m.group('ad')}"[:200], [s]])
        else:
            parcalar[-1][1].append(s)
    parcalar = [(ad, "\n".join(t)) for ad, t in parcalar if t]
    # Yürütme maddesinden sonra gelen geçici/ek maddeler başka kanunlarındır.
    son = max((i for i, (ad, t) in enumerate(parcalar)
               if re.match(r"Madde \d", ad) and YURUTME.search(t[:500])), default=None)
    if son is not None:
        parcalar = [
            (f"Kanuna işlenemeyen hükümler – {ad}", t)
            if i > son and re.match(r"(Geçici |Ek )?Madde \d", ad) else (ad, t)
            for i, (ad, t) in enumerate(parcalar)
        ]
    return parcalar


def md5(s):
    return hashlib.md5(s.encode("utf-8")).hexdigest()


def indir(url):
    hata = None
    for deneme in range(2):
        if deneme:
            time.sleep(20)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=90) as r:
                ham = r.read()
                cs = r.headers.get_content_charset() or "utf-8"
            return ham.decode(cs, "replace")
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            hata = e
    raise RuntimeError(f"indirilemedi: {hata}")


class Db:
    def __init__(self):
        self.url = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/"
        self.key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]

    def __call__(self, method, path, body=None, prefer="return=minimal"):
        req = urllib.request.Request(
            self.url + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={
                "apikey": self.key,
                "Authorization": f"Bearer {self.key}",
                "Content-Type": "application/json",
                "Prefer": prefer,
            },
        )
        with urllib.request.urlopen(req, timeout=60) as r:
            t = r.read()
            return json.loads(t) if t else None


def eski_maddeler(db, kod):
    out = []
    while True:
        p = db("GET", f"mevzuat_madde?belge_kod=eq.{kod}&select=sira,madde,metin_md5"
                      f"&order=sira&limit=1000&offset={len(out)}")
        out += p
        if len(p) < 1000:
            return out


def sade(m):
    """Dipnot numarası ve boşluk farkı madde değişikliği sayılmasın."""
    return re.sub(r"\s+", "", re.sub(r"\[\d+\]|\(\d{1,3}\)(?=\s|$)", "", m))


def degisiklikleri_kaydet(db, kod, yeni):
    """Metni değişen maddeleri eski ve yeni hâliyle mevzuat_degisiklik'e yazar."""
    eski, i = [], 0
    while True:
        p = db("GET", f"mevzuat_madde?belge_kod=eq.{kod}&select=madde,metin&order=sira&limit=200&offset={i}")
        eski += p
        i += len(p)
        if len(p) < 200:
            break
    if not eski:
        return []
    metinler = {sade(e["metin"]) for e in eski}
    ada_gore = {}
    for e in eski:
        ada_gore.setdefault(e["madde"], e["metin"])
    satir = [{"belge_kod": kod, "madde": ad, "eski": ada_gore.get(ad), "yeni": m}
             for ad, m in yeni
             if sade(m) not in metinler and not ad.startswith("Değişiklik listesi")]
    yeni_adlar = {ad for ad, _ in yeni}
    satir += [{"belge_kod": kod, "madde": ad, "eski": m, "yeni": None}
              for ad, m in ada_gore.items()
              if ad not in yeni_adlar and not ad.startswith("Değişiklik listesi")]
    if satir:
        db("POST", "mevzuat_degisiklik", satir)
    return [x["madde"] for x in satir]


def isle(db, b):
    rows = satirlar(indir(b["url"]))
    metin = "\n".join(rows)
    yeni = maddelere_bol(rows)
    if len(metin) < 1500 or len(yeni) < 3:
        raise RuntimeError(f"metin eksik geldi ({len(metin)} harf, {len(yeni)} parça)")
    simdi = datetime.now(timezone.utc).isoformat()
    eski = eski_maddeler(db, b["kod"])
    if eski and len(yeni) < len(eski) * 0.8:
        raise RuntimeError(f"parça sayısı {len(eski)} → {len(yeni)} düştü, yazılmadı")

    ozet = md5(metin)
    # Belgenin metni aynıysa yalnız bölme değişmiştir; değişiklik sayılmaz.
    degisen = degisiklikleri_kaydet(db, b["kod"], yeni) if b["metin_md5"] and ozet != b["metin_md5"] else []
    eski_sira = {e["sira"]: (e["madde"], e["metin_md5"]) for e in eski}
    yaz = []
    for i, (ad, m) in enumerate(yeni, 1):
        h = md5(m)
        if eski_sira.get(i) != (ad, h):
            yaz.append({"belge_kod": b["kod"], "sira": i, "madde": ad,
                        "metin": m, "metin_md5": h, "updated_at": simdi})
    for i in range(0, len(yaz), 100):
        db("POST", "mevzuat_madde?on_conflict=belge_kod,sira", yaz[i:i + 100],
           "resolution=merge-duplicates,return=minimal")
    db("DELETE", f"mevzuat_madde?belge_kod=eq.{b['kod']}&sira=gt.{len(yeni)}")
    db("PATCH", f"mevzuat_belge?kod=eq.{b['kod']}",
       {"metin": metin, "metin_md5": ozet, "kontrol_tarihi": simdi})
    return len(yeni), len(metin), degisen


def main():
    db = Db()
    belgeler = db("GET", "mevzuat_belge?select=kod,ad,url,metin_md5&order=kod")
    sec = set(filter(None, os.environ.get("KODLAR", "").replace(" ", "").split(",")))
    if sec:
        belgeler = [b for b in belgeler if b["kod"] in sec]
    rapor, hatali, ust_uste = [], 0, 0
    for b in belgeler:
        try:
            n, uz, deg = isle(db, b)
            ust_uste = 0
            not_ = "değişen: " + ", ".join(deg[:15]) if deg else ""
            rapor.append(f"| {b['kod']} | ✅ | {n} | {uz} | {not_} |")
        except Exception as e:  # noqa: BLE001 - bir belge diğerlerini durdurmasın
            hatali += 1
            ust_uste += 1
            rapor.append(f"| {b['kod']} | ❌ | | | {str(e)[:200]} |")
        print(rapor[-1], flush=True)
        if ust_uste >= 4:
            rapor.append("| – | ❌ | | | Site üst üste cevap vermedi, durduruldu |")
            print(rapor[-1])
            break
        time.sleep(3)
    ozet = os.environ.get("GITHUB_STEP_SUMMARY")
    if ozet:
        with open(ozet, "a", encoding="utf-8") as f:
            f.write("| Belge | Durum | Parça | Harf | Not |\n|---|---|---|---|---|\n")
            f.write("\n".join(rapor) + "\n")
    sys.exit(1 if hatali else 0)


if __name__ == "__main__":
    main()
