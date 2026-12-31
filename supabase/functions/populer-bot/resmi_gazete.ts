// Resmî Gazete taraması: 1) başlık elemesi, 2) seçilen belgelerin metni.
import { rgEle, type Kat } from "./kural.ts";
import { UA } from "./feeds.ts";

const RG = "https://www.resmigazete.gov.tr";
export type RgMadde = { baslik: string; url: string; bolum: string; kat: Kat; gun: string; mukerrer: number; pdf: boolean };
export type Belge = { metin: string; kesildi: boolean; tablo: boolean; uyari: string[] };
const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tr = (d: string) => d.split("-").reverse().join(".");

const varlik = (s: string) => s.replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (_, h, d) => String.fromCodePoint(h ? parseInt(h, 16) : Number(d)))
  .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
export const duzMetin = (h: string) => varlik(h.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|xml|head)\b[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|h[1-6]|li|div|tr)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
  .replace(/[ \t\r\u00a0\u2008]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

/** utf-8 / windows-1254 ayrımı: önce sayfanın yazdığı, yoksa geçerli utf-8 mi diye bakılır. */
export function cozumle(b: Uint8Array, tur = ""): string {
  const bas = new TextDecoder("latin1").decode(b.subarray(0, 3000)) + tur;
  if (/windows-1254|iso-8859-9/i.test(bas)) return new TextDecoder("windows-1254").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1254").decode(b); }
}
async function al(url: string): Promise<{ b: Uint8Array; tur: string }> {
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { b: new Uint8Array(await r.arrayBuffer()), tur: r.headers.get("content-type") ?? "" };
}

/** Fihristteki bütün maddeler (bölüm başlığıyla). İlan bölümü alınmaz. */
export function fihrist(html: string, gun: string): { baslik: string; url: string; bolum: string }[] {
  const out: { baslik: string; url: string; bolum: string }[] = [];
  let bolum = "";
  for (const m of html.matchAll(/<div class="card-title html-title"[^>]*>([\s\S]*?)<\/div>|<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (m[1] !== undefined) { bolum = duzMetin(m[1]); continue; }
    const yol = m[2];
    if (/\/ilanlar\//.test(yol) || !new RegExp(`eskiler/\\d{4}/\\d{2}/${gun.replace(/-/g, "")}(?:M\\d+)?-[\\w-]+\\.(?:html?|pdf)$`, "i").test(yol)) continue;
    const baslik = duzMetin(m[3]).replace(/\s+/g, " ").replace(/^[–—\-•\s]+/, "").slice(0, 500);
    if (baslik.length >= 8) out.push({ baslik, url: new URL(yol, RG).href, bolum });
  }
  return out;
}
/** O günün sayfasında adı geçen mükerrer sayılar. */
export const mukerrerler = (html: string, gun: string) =>
  [...new Set([...html.matchAll(new RegExp(`fihrist\\?tarih=${gun}&(?:amp;)?mukerrer=(\\d+)`, "g"))].map((m) => Number(m[1])))].sort((a, b) => a - b);

export async function rgTara(gunler: string[], gorulen: (urls: string[]) => Promise<Set<string>>) {
  const maddeler: RgMadde[] = [], hatalar: string[] = [];
  let toplam = 0;
  const ekle = (html: string, gun: string, no: number) => {
    const l = fihrist(html, gun);
    toplam += l.length;
    for (const x of l) { const kat = rgEle(x.baslik, x.bolum); if (kat) maddeler.push({ ...x, kat, gun, mukerrer: no, pdf: /\.pdf$/i.test(x.url) }); }
    return l.length;
  };
  for (const gun of gunler) {
    try {
      const a = await al(`${RG}/${tr(gun)}`);
      const html = cozumle(a.b, a.tur);
      if (!ekle(html, gun, 0) && !html.includes("gunluk-akis")) hatalar.push(`Resmî Gazete ${tr(gun)} (sayfa yapısı değişmiş olabilir)`);
      for (const no of mukerrerler(html, gun)) {
        await bekle(800);
        try { const m = await al(`${RG}/fihrist?tarih=${gun}&mukerrer=${no}`); ekle(cozumle(m.b, m.tur), gun, no); }
        catch (e) { hatalar.push(`Resmî Gazete ${tr(gun)} ${no}. mükerrer`); console.error("rg mükerrer", String(e).slice(0, 100)); }
      }
    } catch (e) { hatalar.push(`Resmî Gazete ${tr(gun)}`); console.error("rg", gun, String(e).slice(0, 100)); }
    await bekle(800);
  }
  const g = await gorulen(maddeler.map((m) => m.url));
  return { maddeler: [...new Map(maddeler.filter((m) => !g.has(m.url)).map((m) => [m.url, m])).values()], toplam, hatalar };
}

const SINIR = 3500;
/** Belgenin ilk ~3500 karakteri. PDF'lerde kararın metni görüntü olduğu için okuyucu (yapay zekâ) kullanılır. */
export async function belgeOku(url: string, pdfOku: (b: Uint8Array) => Promise<string>): Promise<Belge> {
  if (!/^https:\/\/www\.resmigazete\.gov\.tr\/eskiler\//.test(url)) throw new Error("Resmî Gazete belgesi değil");
  const a = await al(url);
  if (/\.pdf$/i.test(url)) {
    if (a.b.length > 5_000_000) return { metin: "", kesildi: true, tablo: false, uyari: ["PDF çok büyük, metni okunamadı"] };
    let t = "";
    try { t = (await pdfOku(a.b)).trim(); } catch (e) { console.error("pdf", String(e).slice(0, 120)); }
    if (t.length < 80) return { metin: "", kesildi: true, tablo: false, uyari: ["PDF metni okunamadı; yalnız başlığa dayanıyor"] };
    return { metin: t.slice(0, SINIR), kesildi: t.length > SINIR, tablo: false, uyari: ["Metin PDF görüntüsünden okundu; rakamları asıl belgeyle karşılaştır"] };
  }
  const html = cozumle(a.b, a.tur);
  const t = duzMetin(html);
  // Sayfa düzeni için kullanılan tek hücreli tablolar sayılmaz.
  const tablo = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].some((m) => (m[0].match(/<td\b/gi) ?? []).length > 12);
  return { metin: t.slice(0, SINIR), kesildi: t.length > SINIR, tablo, uyari: [] };
}
export { bekle };
