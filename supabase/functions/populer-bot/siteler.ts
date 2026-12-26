// Resmî kurum duyuruları: SGK, Aile Bakanlığı, Sağlık Bakanlığı, İŞKUR. Yalnız üzerinde tarih yazan duyurular alınır.
// Siteler Asya'dan gelen istekleri reddedebildiği için okuma Frankfurt bölgesinde yapılır (index.ts "siteler" çağrısı).
import { UA } from "./feeds.ts";
import { cozumle, duzMetin } from "./resmi_gazete.ts";
import { KEY, SUPABASE_URL } from "./config.ts";
import { kategoriBul, type Kat, kucuk } from "./kural.ts";

const REGION = "eu-central-1";
const SITELER: { ad: string; url: string[] }[] = [
  { ad: "SGK", url: ["https://www.sgk.gov.tr/Duyuru"] },
  { ad: "Aile Bakanlığı", url: ["https://www.aile.gov.tr/haberler", "https://www.aile.gov.tr/duyurular"] },
  { ad: "Sağlık Bakanlığı", url: ["https://www.saglik.gov.tr/"] },
  { ad: "İŞKUR", url: ["https://www.iskur.gov.tr/duyurular/", "https://www.iskur.gov.tr/haberler/"] },
];
export type Duyuru = { baslik: string; url: string; kurum: string; gun: string };

const AY = ["ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık"];
export function gunBul(s: string): string {
  const k = kucuk(s);
  const a = k.match(/(20\d{2})-(\d{2})-(\d{2})/);
  if (a) return a[0];
  const b = k.match(/(?<!\d)(\d{1,2})[./](\d{1,2})[./](20\d{2})/);
  if (b) return `${b[3]}-${b[2].padStart(2, "0")}-${b[1].padStart(2, "0")}`;
  const c = k.match(new RegExp(`(?<!\\d)(\\d{1,2}) (${AY.join("|")}) (20\\d{2})`));
  return c ? `${c[3]}-${String(AY.indexOf(c[2]) + 1).padStart(2, "0")}-${c[1].padStart(2, "0")}` : "";
}
async function sayfa(url: string): Promise<string> {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html" }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const h = cozumle(new Uint8Array(await r.arrayBuffer()), r.headers.get("content-type") ?? "");
  if (/<title>\s*Request Rejected/i.test(h)) throw new Error("site isteği reddetti");
  return h;
}
/** Kurulum denemesi: sayfadaki bağlantılar ve çevreleri. */
export async function hamSiteler() {
  return await Promise.all(SITELER.flatMap((s) => s.url.map(async (url) => {
    try {
      const h = await sayfa(url);
      const l = [...h.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ u: m[1], t: duzMetin(m[2]).replace(/\s+/g, " ").slice(0, 160), c: duzMetin(h.slice(m.index! + m[0].length, m.index! + m[0].length + 300)).replace(/\s+/g, " ").slice(0, 80) }));
      return { url, n: h.length, l: l.filter((x) => x.t.length > 25).slice(0, 60) };
    } catch (e) { return { url, hata: String(e).slice(0, 100) }; }
  })));
}
