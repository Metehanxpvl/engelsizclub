#!/usr/bin/env python3
"""GEÇİCİ deneme: büyükşehir belediyelerinin etkinlik sayfası adreslerini yoklar.

Veritabanına hiçbir şey yazmaz. Test dalı birleşmeden önce silinecek.
Her aday adres için: HTTP durumu, görünen metin uzunluğu ve metindeki
güncel tarih izi sayısı (Aralık/Ocak, gg.aa.yyyy) yazılır.
"""

from __future__ import annotations

import re
import sys
import time

import httpx
from bs4 import BeautifulSoup

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36 EngelsizClubBot/1.0"

SITES = {
    "Adana": ["https://www.adana.bel.tr"],
    "Ankara": ["https://www.ankara.bel.tr"],
    "Antalya": ["https://www.antalya.bel.tr"],
    "Aydın": ["https://www.aydin.bel.tr"],
    "Balıkesir": ["https://www.balikesir.bel.tr"],
    "Bursa": ["https://www.bursa.bel.tr"],
    "Denizli": ["https://www.denizli.bel.tr"],
    "Diyarbakır": ["https://www.diyarbakir.bel.tr"],
    "Erzurum": ["https://www.erzurum.bel.tr"],
    "Eskişehir": ["https://www.eskisehir.bel.tr"],
    "Gaziantep": ["https://www.gaziantep.bel.tr"],
    "Hatay": ["https://www.hatay.bel.tr"],
    "Kahramanmaraş": ["https://www.kahramanmaras.bel.tr"],
    "Kayseri": ["https://www.kayseri.bel.tr"],
    "Kocaeli": ["https://www.kocaeli.bel.tr"],
    "Konya": ["https://www.konya.bel.tr"],
    "Malatya": ["https://www.malatya.bel.tr"],
    "Manisa": ["https://www.manisa.bel.tr"],
    "Mardin": ["https://www.mardin.bel.tr"],
    "Mersin": ["https://www.mersin.bel.tr"],
    "Muğla": ["https://www.mugla.bel.tr"],
    "Ordu": ["https://www.ordu.bel.tr"],
    "Sakarya": ["https://www.sakarya.bel.tr"],
    "Samsun": ["https://www.samsun.bel.tr"],
    "Şanlıurfa": ["https://www.sanliurfa.bel.tr"],
    "Tekirdağ": ["https://www.tekirdag.bel.tr"],
    "Trabzon": ["https://www.trabzon.bel.tr"],
    "Van": ["https://www.van.bel.tr"],
    "Türkiye-DT": ["https://www.devlettiyatrolari.gov.tr"],
    "Türkiye-DOB": ["https://www.operabale.gov.tr"],
}

PATHS = [
    "/etkinlikler", "/tr/etkinlikler", "/etkinlik", "/tr/etkinlik",
    "/etkinlik-takvimi", "/tr/etkinlik-takvimi", "/kultur-sanat",
    "/kultur-sanat-etkinlikleri", "/Etkinlikler", "/etkinliklerimiz",
    "/tr/Etkinlikler", "/kultursanat", "/duyurular/etkinlikler",
]

DATE_RE = re.compile(
    r"(\b\d{1,2}[./]\d{1,2}[./]20(?:26|27)\b)|\b(\d{1,2}\s+(?:Aralık|ARALIK|Ocak|OCAK))",
)


def score(html: str) -> tuple[int, int, list[str]]:
    soup = BeautifulSoup(html, "html.parser")
    for t in soup(["script", "style", "noscript"]):
        t.decompose()
    text = soup.get_text(" ", strip=True)
    hits = DATE_RE.findall(text)
    links = []
    for a in soup.find_all("a", href=True):
        h = a["href"]
        if re.search(r"etkinlik|kultur|sanat|takvim|program|repertuvar|oyun", h, re.I):
            links.append(h)
    return len(text), len(hits), links[:12]


def main() -> int:
    with httpx.Client(follow_redirects=True, timeout=20.0, headers={"User-Agent": UA}, verify=False) as http:
        for city, bases in SITES.items():
            best = None
            for base in bases:
                try:
                    res = http.get(base)
                    n, h, links = score(res.text)
                    print(f"{city}\tANA\t{res.status_code}\t{res.url}\ttext={n}\tdates={h}\tlinks={links}", flush=True)
                except Exception as exc:  # noqa: BLE001
                    print(f"{city}\tANA\tERR\t{base}\t{exc}", flush=True)
                for path in PATHS:
                    url = base + path
                    try:
                        res = http.get(url)
                    except Exception as exc:  # noqa: BLE001
                        continue
                    if res.status_code != 200:
                        continue
                    n, h, _ = score(res.text)
                    if h and (best is None or h > best[2]):
                        best = (str(res.url), n, h)
                    time.sleep(0.3)
            print(f"{city}\tEN_IYI\t{best}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
