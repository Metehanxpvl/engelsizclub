// Resmî kurum duyuruları: SGK, İŞKUR, Aile Bakanlığı, Sağlık Bakanlığı. Yalnız üzerinde tarih yazan son 7 günün
// duyuruları alınır; ihale, personel alımı, toplantı, ziyaret gibi vatandaşı ilgilendirmeyenler elenir.
// Bu siteler bazı bölgelerden gelen istekleri reddettiği için okuma Frankfurt'ta yapılır (index.ts "siteler" çağrısı).
import { UA } from "./feeds.ts";
import { cozumle, duzMetin } from "./resmi_gazete.ts";
import { KEY, SUPABASE_URL } from "./config.ts";
import { benzerlik, kategoriBul, type Kat, kokler, kucuk } from "./kural.ts";

const REGION = "eu-central-1";
type Site = { ad: string; kat: Kat; yol: RegExp; url: string[] };
const SITELER: Site[] = [
  { ad: "SGK", kat: "SGK_Calisma", yol: /^\/duyuru\/detay\/./i, url: ["https://www.sgk.gov.tr/Duyuru"] },
  { ad: "İŞKUR", kat: "SGK_Calisma", yol: /^\/(?:duyurular|haberler)\/[^/]+\/?$/, url: ["https://www.iskur.gov.tr/duyurular/", "https://www.iskur.gov.tr/haberler/"] },
  { ad: "Aile Bakanlığı", kat: "Sosyal_Yardim_Egitim", yol: /^\/(?:duyurular|haberler)\/[^/]+\/?$/, url: ["https://www.aile.gov.tr/haberler", "https://www.aile.gov.tr/duyurular"] },
  { ad: "Sağlık Bakanlığı", kat: "Saglik_GSS", yol: /\/TR-\d+\//, url: ["https://www.saglik.gov.tr/"] },
];
export type Duyuru = { baslik: string; url: string; kurum: string; gun: string; kat: Kat };

const AY = ["oca", "şub", "mar", "nis", "may", "haz", "tem", "ağu", "eyl", "eki", "kas", "ara"];
const TARIH = `(\\d{1,2})(?:[./](\\d{1,2})[./]| (${AY.join("|")})\\p{L}* )(20\\d{2})`;
const BAS = new RegExp(`^${TARIH}(?: \\d{2}:\\d{2})?`, "u"), SON = new RegExp(`(?<!\\d)${TARIH}$`, "u");
const gunYap = (m: RegExpMatchArray | null) => m ? `${m[4]}-${(m[2] ?? String(AY.indexOf(m[3]) + 1)).padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";

/** Listedeki tarihli duyurular. Tarih bağlantı yazısının başında, sonunda ya da hemen ardında olabilir. */
export function duyuruCoz(html: string, taban: string, s: Site): Duyuru[] {
  const out = new Map<string, Duyuru>();
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u: URL;
    try { u = new URL(m[1], taban); } catch { continue; }
    if (!izinli(u.href) || !s.yol.test(u.pathname) || out.has(u.href)) continue;
    let t = duzMetin(m[2]).replace(/\s+/g, " ").trim();
    const bas = kucuk(t).match(BAS), son = bas ? null : kucuk(t).match(SON);
    const ard = bas || son ? null : kucuk(duzMetin(html.slice(m.index! + m[0].length, m.index! + m[0].length + 400).replace(/<[^>]*$/, ""))).match(BAS);
    const gun = gunYap(bas ?? son ?? ard);
    if (!gun) continue;
    if (bas) t = t.slice(bas[0].length); else if (son) t = t.slice(0, -son[0].length);
    // Başlığın ardındaki birim adı, "YENİ" etiketi ve "Haberin Detayı" yazısı başlıktan değildir.
    t = t.trim().replace(/\s*Haberin Detayı$/, "").replace(/\s+YENİ$/, "").replace(/(?:\s+(?:\p{Lu}[\p{Lu}.,]*|VE))*\s+(?:MÜDÜRLÜĞÜ|BAŞKANLIĞI|MÜŞAVİRLİĞİ)$/u, "").trim();
    if (t.length >= 10) out.set(u.href, { baslik: t.slice(0, 300), url: u.href, kurum: s.ad, gun, kat: kategoriBul(t) ?? s.kat });
  }
  return [...out.values()];
}
const izinli = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && /(?:^|\.)(?:sgk|iskur|aile|saglik)\.gov\.tr$/.test(x.hostname); } catch { return false; } };

const GURULTU = /ihale|zeyilname|teklife çağrı|satış ilan|satın al[ıi]m|gayrimenkul|personel|işçi alım|memur alım|sözleşmeleri? hakkında|sözleşmesi$|müfettiş|uzman yardımcı|görevde yükselme|unvan değiş|ünvan değiş|yer değiş|atanma|yerleştirme|(?<!\p{L})kura(?:s[ıi])?(?!\p{L})|sınav|mali tablo|stratejik plan|bütçe|sistem altyapı|bakım çalışma|protokol|konuştu|katıldı|ziyaret|bir araya|görüştü|yanıtladı|toplantı|tören|açılış|temeli at|çalıştay|fuar|kongre|resepsiyon|kutla|anma|taziye|başsağlığı|mesajı/u;
const KORU = /ekpss|engelli|özel gereksinim|ödeme|ödeneğ|destek|başvuru/u;
const HEP = /konuştu|katıldı|ziyaret|bir araya|görüştü|toplantı|tören|ihale|satış ilan|zeyilname|teklife çağrı|protokol/u;
const ALIM = /personel|işçi alım|memur alım/u, ENGELLI = /ekpss|engelli|özel gereksinim/u;
// Sitede kısaltılmış başlıkların ("...") tamamı linkte yazar.
const LINK_GURULTU = /(?:isci|personel|memur)i?-alim|ihale|zeyilname/;
/** Vatandaşın cebini ya da hakkını etkilemeyen duyurular elenir. */
export const duyuruEle = (b: string, url = "") => { const k = kucuk(b); return (!LINK_GURULTU.test(url) || ENGELLI.test(k)) && !HEP.test(k) && (!ALIM.test(k) || ENGELLI.test(k)) && (!GURULTU.test(k) || KORU.test(k)); };

async function sayfa(url: string): Promise<string> {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html" }, signal: AbortSignal.timeout(18_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const h = cozumle(new Uint8Array(await r.arrayBuffer()), r.headers.get("content-type") ?? "");
  if (/<title>\s*Request Rejected/i.test(h)) throw new Error("site isteği reddetti");
  return h;
}
/** Duyuru sayfasının metni: başlığın geçtiği yerden sonrası (menüler alınmaz). */
export function govde(html: string, baslik: string): string {
  const t = duzMetin(html.replace(/<(nav|header|footer|noscript|svg)\b[\s\S]*?<\/\1>/gi, " "));
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const k = t.toLocaleLowerCase("tr"), ara = baslik.replace(/\s*\.\.\.$/, "").toLocaleLowerCase("tr").slice(0, 45);
  let i = k.lastIndexOf(ara);
  // Başlık sayfanın sonunda da geçebilir; ardından yeterince metin gelen en son yer seçilir.
  while (i > 0 && t.length - i < 400) { const o = k.lastIndexOf(ara, i - 1); if (o < 0) break; i = o; }
  if (i < 0 && h1) i = t.indexOf(duzMetin(h1[1]).slice(0, 40));
  return i < 0 ? "" : t.slice(i, i + 3000).split("Erişilebilirlik Menüsü")[0].trim();
}

// ---- Frankfurt tarafı
export async function sitelerOku(b: { oku?: { url: string; baslik: string }[] }) {
  if (Array.isArray(b.oku)) {
    return { metinler: await Promise.all(b.oku.slice(0, 8).map(async (x) => {
      try { return izinli(x.url) ? govde(await sayfa(x.url), String(x.baslik)) : ""; } catch (e) { console.error("duyuru", x.url, String(e).slice(0, 100)); return ""; }
    })) };
  }
  const hatalar: string[] = [];
  const l = await Promise.all(SITELER.flatMap((s) => s.url.map(async (url) => {
    try {
      const d = duyuruCoz(await sayfa(url), url, s);
      if (!d.length) throw new Error("tarihli duyuru bulunamadı, sayfa yapısı değişmiş olabilir");
      return d;
    } catch (e) { hatalar.push(s.ad); console.error("kurum", url, String(e).slice(0, 120)); return []; }
  })));
  return { bolge: Deno.env.get("SB_REGION"), duyurular: l.flat(), hatalar: [...new Set(hatalar)] };
}
// ---- Çağıran taraf
// deno-lint-ignore no-explicit-any
async function uzak(b: unknown): Promise<any> {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/populer-bot`, { method: "POST", signal: AbortSignal.timeout(28_000), headers: { "content-type": "application/json", "x-story-key": KEY, "x-region": REGION }, body: JSON.stringify({ action: "siteler", ...(b as object) }) });
  if (!r.ok) throw new Error(`siteler ${r.status}`);
  return await r.json();
}
/** Son günlerin elenmiş duyuruları; bir kurum okunamazsa diğerleri devam eder. */
export async function kurumTara(ilkGun: string, gorulen: (u: string[]) => Promise<Set<string>>): Promise<{ duyurular: Duyuru[]; toplam: number; hatalar: string[] }> {
  try {
    const j = await uzak({});
    const yeni = (j.duyurular as Duyuru[]).filter((d) => d.gun >= ilkGun);
    const uygun = yeni.filter((d) => duyuruEle(d.baslik, d.url)).sort((a, b) => b.gun.localeCompare(a.gun));
    const g = await gorulen(uygun.map((d) => d.url));
    return { duyurular: uygun.filter((d) => !g.has(d.url)), toplam: yeni.length, hatalar: j.hatalar };
  } catch (e) { console.error("kurumlar", String(e).slice(0, 120)); return { duyurular: [], toplam: 0, hatalar: ["Kurum duyuruları (SGK, İŞKUR, bakanlıklar)"] }; }
}
export async function duyuruMetinleri(l: Duyuru[]): Promise<string[]> {
  if (!l.length) return [];
  try { return (await uzak({ oku: l.map((d) => ({ url: d.url, baslik: d.baslik })) })).metinler; } catch (e) { console.error("duyuru metni", String(e).slice(0, 120)); return []; }
}
/** Mevzuat bekçisinin admine zaten yazdığı duyuru mu? (aynı link ya da aynı konu) */
export const bildirildi = (d: { url: string; baslik: string }, bulunan: { url: string; title: string }[]) =>
  bulunan.some((x) => x.url === d.url || benzerlik(kokler(x.title), kokler(d.baslik)) >= 0.75);
