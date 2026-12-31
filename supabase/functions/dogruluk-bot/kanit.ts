// Doğrulama kanıtı toplar (yapay zekâsız). Kanıt yalnız şunlardan gelir:
//  1) uygulamanın kendi bilgi bankası (Hak Sorgulama, Destek Sorgulama/SUT, bot bilgi bankası) — kaynağı ve tarihiyle
//  2) resmî *.gov.tr sayfaları (research.ts: Aile Bakanlığı S.S.S., haber ve duyurular)
//  3) kanun ve yönetmelik arşivi (mevzuat.gov.tr metinleri, madde madde)
//  4) PubMed özetleri (sağlık ve bilim iddiaları)
// Yapay zekânın kendi bilgisi asla kanıt sayılmaz.
import { type Any, db, kisa } from "./ortak.ts";
import { candidates, readOfficial } from "./research.ts";
import { eskiTutarBul, type Guvenlik, guvenlik, maddeAra, temizle } from "./mevzuat.ts";

export type Kanit = { id: string; kaynak: string; url: string; tarih: string; metin: string; tip: "uygulama" | "resmi" | "pubmed" };

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const NCBI_EMAIL = (Deno.env.get("NCBI_EMAIL") ?? "").trim();
const NCBI = `&tool=engelsizclub${NCBI_EMAIL ? `&email=${encodeURIComponent(NCBI_EMAIL)}` : ""}`;

export function sade(s: unknown): string {
  return String(s ?? "").replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase()
    .replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
const DOLGU = new Set("ve ile icin bir bu da de mi mu ne olan olarak gibi daha cok en her tum ya veya ama kadar sonra once nasil hangi kimler var yok".split(" "));
export const kelimeler = (s: unknown) => [...new Set(sade(s).split(" ").filter((w) => w.length >= 3 && !DOLGU.has(w)))];
/** İki metnin ortak anlamlı kelime sayısı (Türkçe ekleri için ilk 5 harf karşılaştırılır). */
export function ortak(a: string[], b: string[]): number {
  const kok = (w: string) => w.slice(0, 5);
  const bs = new Set(b.map(kok));
  return new Set(a.map(kok).filter((k) => bs.has(k))).size;
}

let bilgiOnbellek: { at: number; l: Omit<Kanit, "id">[]; guv: Guvenlik } | null = null;
async function bilgiBankasi(): Promise<{ l: Omit<Kanit, "id">[]; guv: Guvenlik }> {
  if (bilgiOnbellek && Date.now() - bilgiOnbellek.at < 600_000) return bilgiOnbellek;
  const guv = await guvenlik(db());
  const metinler = (v: unknown) => (Array.isArray(v) ? v : []).map((x: Any) => String(x?.metin ?? (x?.soru ? `${x.soru} ${x.cevap}` : x) ?? "")).filter(Boolean).join("; ");
  const [{ data: h }, { data: u }, { data: b }] = await Promise.all([
    db().from("app_rights").select("id,title,amount,description,steps,where_text,kaynaklar,dosya,son_guncelleme,updated_at").eq("active", true),
    db().from("destek_sorgu_urunler").select("*").limit(200),
    db().from("bot_bilgi_bankasi").select("id,baslik,metin,kaynak,kaynak_url,kaynak_tarihi,updated_at").eq("aktif", true),
  ]);
  const l: Omit<Kanit, "id">[] = [];
  for (const r of h ?? []) {
    const k = Array.isArray(r.kaynaklar) ? r.kaynaklar[0] : null;
    const metin = temizle(guv, `hak:${r.id}`, `${r.title}. Tutar: ${r.amount ?? "-"}. ${r.description ?? ""} Kimler: ${metinler(r.dosya?.kimler)} Kimler alamaz: ${metinler(r.dosya?.kimlerAlamaz)} Başvuru: ${r.where_text ?? ""} ${JSON.stringify(r.steps ?? "")} ${metinler(r.dosya?.sss)}`);
    if (metin === null) continue; // dayandığı madde değişti, onay bekliyor
    l.push({ tip: "uygulama", kaynak: `Uygulama · Hak Dosyası: ${r.title}${k?.ad ? ` (${k.ad})` : ""}`, url: k?.url ?? "", tarih: String(r.son_guncelleme ?? r.updated_at ?? "").slice(0, 10),
      metin: kisa(metin, 4000) });
  }
  for (const r of u ?? []) {
    l.push({ tip: "uygulama", kaynak: `Uygulama · Destek Sorgulama (SUT): ${r.ad ?? r.name ?? r.title ?? r.id}`, url: r.kaynak_url ?? r.source_url ?? "", tarih: String(r.updated_at ?? "").slice(0, 10),
      metin: kisa(JSON.stringify(r).replace(/[{}"]/g, " "), 1200) });
  }
  for (const r of b ?? []) {
    const metin = temizle(guv, `bilgi:${r.id}`, `${r.baslik}. ${r.metin}`);
    if (metin === null) continue;
    l.push({ tip: "uygulama", kaynak: `Bot bilgi bankası: ${r.baslik}${r.kaynak ? ` (${r.kaynak})` : ""}`, url: r.kaynak_url ?? "", tarih: String(r.kaynak_tarihi ?? r.updated_at ?? "").slice(0, 10), metin: kisa(metin, 2700) });
  }
  bilgiOnbellek = { at: Date.now(), l, guv };
  return bilgiOnbellek;
}

let resmiOnbellek: { at: number; l: { url: string; title: string }[] } | null = null;
async function resmiAdaylar() {
  if (resmiOnbellek && Date.now() - resmiOnbellek.at < 3600_000) return resmiOnbellek.l;
  resmiOnbellek = { at: Date.now(), l: await candidates().catch(() => []) };
  return resmiOnbellek.l;
}

async function pubmed(sorgu: string, adet = 3): Promise<Omit<Kanit, "id">[]> {
  if (!sorgu.trim()) return [];
  const e = await (await fetch(`${EUTILS}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(sorgu)}&retmax=${adet}&sort=relevance&retmode=json${NCBI}`, { signal: AbortSignal.timeout(15_000) })).json();
  const ids: string[] = e?.esearchresult?.idlist ?? [];
  if (!ids.length) return [];
  const x = await (await fetch(`${EUTILS}/efetch.fcgi?db=pubmed&id=${ids.join(",")}&retmode=xml${NCBI}`, { signal: AbortSignal.timeout(20_000) })).text();
  return [...x.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)].map((m) => {
    const a = m[1];
    const pmid = (a.match(/<PMID[^>]*>(\d+)<\/PMID>/) ?? [])[1] ?? "";
    const baslik = ((a.match(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/) ?? [])[1] ?? "").replace(/<[^>]+>/g, "");
    const ozet = [...a.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g)].map((z) => z[1].replace(/<[^>]+>/g, "")).join(" ");
    const yil = (a.match(/<PubDate>[\s\S]*?<Year>(\d{4})<\/Year>/) ?? [])[1] ?? "";
    const turler = [...a.matchAll(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/g)].map((z) => z[1]).join(", ");
    return { tip: "pubmed" as const, kaynak: `PubMed: ${kisa(baslik, 100)} (${turler})`, url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`, tarih: yil, metin: kisa(`${baslik}. ${ozet}`, 1500) };
  });
}

export type Iddia = { no: number; metin: string; tur: string; arama?: string; en_arama?: string };

/** İddialar için kanıt listesi (en fazla ~12 kanıt, resmî sayfa okuma en fazla 4). */
export async function kanitTopla(iddialar: Iddia[]): Promise<{ kanitlar: Kanit[]; iddiaKanit: Record<number, string[]>; hatalar: string[]; eski: Record<number, string[]> }> {
  const hatalar: string[] = [];
  const kanitlar: Kanit[] = [];
  const iddiaKanit: Record<number, string[]> = {};
  const ekle = (k: Omit<Kanit, "id">, no: number) => {
    let var_ = kanitlar.find((x) => x.url && x.url === k.url && x.kaynak === k.kaynak);
    if (!var_) { var_ = { ...k, id: `K${kanitlar.length + 1}` }; kanitlar.push(var_); }
    (iddiaKanit[no] ??= []).includes(var_.id) || iddiaKanit[no].push(var_.id);
  };
  let bilgi: Omit<Kanit, "id">[] = [];
  let guv: Guvenlik | null = null;
  try { ({ l: bilgi, guv } = await bilgiBankasi()); } catch (e) { hatalar.push(`bilgi bankası: ${String(e).slice(0, 60)}`); }
  let resmi: { url: string; title: string }[] = [];
  const resmiOku: { url: string; no: number }[] = [];
  if (iddialar.some((i) => /mevzuat|tutar|tarih|sart|yardim|hak/.test(i.tur))) {
    try { resmi = await resmiAdaylar(); } catch (e) { hatalar.push(`resmî sayfalar: ${String(e).slice(0, 60)}`); }
  }
  for (const i of iddialar) {
    const kw = kelimeler(`${i.metin} ${i.arama ?? ""}`);
    // 1) Uygulama bilgi bankası: en az 2 ortak anlamlı kelime
    bilgi.map((b) => ({ b, s: ortak(kw, kelimeler(`${b.kaynak} ${b.metin.slice(0, 400)}`)) })).filter((x) => x.s >= 2)
      .sort((a, b) => b.s - a.s).slice(0, 2).forEach((x) => ekle(x.b, i.no));
    // 2) Resmî sayfa adayları (başlık/slug eşleşmesi)
    if (resmi.length && /mevzuat|tutar|tarih|sart|yardim|hak/.test(i.tur)) {
      resmi.map((r) => ({ r, s: ortak(kw, kelimeler(r.title)) })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, 2)
        .forEach((x) => resmiOku.push({ url: x.r.url, no: i.no }));
    }
  }
  // 3) Kanun arşivi: iddiayla en az 2 ortak anlamlı kelimesi olan en yakın 2 madde
  await Promise.all(iddialar.filter((i) => /mevzuat|tutar|tarih|sart|yardim|hak/.test(i.tur)).map(async (i) => {
    const soru = `${i.metin} ${i.arama ?? ""}`;
    for (const m of await maddeAra(db(), soru, 2, 2500)) {
      if (ortak(kelimeler(soru), kelimeler(`${m.belge} ${m.metin}`)) < 2) continue;
      ekle({ tip: "resmi", kaynak: `Kanun arşivi: ${m.ad}`, url: m.url, tarih: m.tarih, metin: m.metin }, i.no);
    }
  }));
  // Süresi dolan tutarı yazan iddialar (yapay zekâya sorulmadan işaretlenir)
  const eski: Record<number, string[]> = {};
  if (guv) for (const i of iddialar) { const e = eskiTutarBul(guv, i.metin); if (e.length) eski[i.no] = e; }
  const okunacak = [...new Set(resmiOku.map((r) => r.url))].slice(0, 4);
  if (okunacak.length) {
    try {
      const sayfalar = await readOfficial(okunacak);
      for (const s of sayfalar) for (const r of resmiOku.filter((x) => x.url === s.url)) {
        ekle({ tip: "resmi", kaynak: `Resmî sayfa: ${kisa(s.title, 90)}`, url: s.url, tarih: s.date, metin: kisa(s.text, 1800) }, r.no);
      }
    } catch (e) { hatalar.push(`resmî sayfa okuma: ${String(e).slice(0, 60)}`); }
  }
  // 4) PubMed: sağlık/bilim/ilaç iddiaları (en fazla 3 sorgu)
  for (const i of iddialar.filter((x) => /saglik|bilim|ilac|tedavi/.test(x.tur) && x.en_arama).slice(0, 3)) {
    try { for (const k of await pubmed(String(i.en_arama))) ekle(k, i.no); } catch (e) { hatalar.push(`PubMed: ${String(e).slice(0, 60)}`); }
  }
  return { kanitlar: kanitlar.slice(0, 24), iddiaKanit, hatalar, eski };
}


export const DURUM: Record<string, { simge: string; ad: string }> = {
  dogrulandi: { simge: "🟢", ad: "Kaynakla doğrulandı" },
  kismen: { simge: "🟡", ad: "Kısmen doğrulandı" },
  guncellik: { simge: "🟠", ad: "Güncelliği belirsiz" },
  celisiyor: { simge: "🔴", ad: "Kaynakla çelişiyor" },
  yok: { simge: "⚪", ad: "Yeterli kaynak bulunamadı" },
};

/** Yapay zekâ yargısını kurallarla sınırlar:
 *  - iddiaya bağlanmamış kanıtı gösteren ya da hiç kanıt göstermeyen sonuç ⚪ olur
 *  - süresi dolmuş tutar yazan iddia 🔴 olur
 *  - tutar/tarih/şart/mevzuat iddiası son 1 yıldan yeni bir kaynakla desteklenmiyorsa 🟢 yerine 🟠 olur */
export function sonucDuzelt(iddialar: Iddia[], yargi: Any[], iddiaKanit: Record<number, string[]>, kanitlar: Kanit[], now = Date.now(), eski: Record<number, string[]> = {}) {
  const yilOnce = now - 365 * 86_400_000;
  return iddialar.map((i) => {
    const y = (yargi ?? []).find((s: Any) => Number(s?.no) === i.no) ?? {};
    const izinli = new Set(iddiaKanit[i.no] ?? []);
    const kanit: string[] = (Array.isArray(y.kanit) ? y.kanit.map(String) : []).filter((k: string) => izinli.has(k));
    let durum = DURUM[y.durum] ? String(y.durum) : "yok";
    if (durum !== "yok" && !kanit.length) durum = "yok";
    if (durum === "dogrulandi" && /tutar|tarih|sart|mevzuat|yardim/.test(i.tur)) {
      const tarihler = kanitlar.filter((k) => kanit.includes(k.id)).map((k) => Date.parse(k.tarih.length === 4 ? `${k.tarih}-12-31` : k.tarih));
      if (!tarihler.some((t) => t > yilOnce)) durum = "guncellik";
    }
    if (eski[i.no]) return { ...i, durum: "celisiyor", kanit, aciklama: `${eski[i.no].join(", ")} tutarının süresi doldu. Yeni dönem tutarını resmî kaynaktan yazmadan paylaşma.` };
    return { ...i, durum, kanit, aciklama: durum === "yok" && !izinli.size ? "Uygulama bilgi bankasında, resmî sayfalarda ve PubMed'de bu iddiayla eşleşen kaynak bulunamadı." : kisa(y.aciklama ?? "", 300) };
  });
}
