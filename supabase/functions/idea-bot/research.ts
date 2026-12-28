// Bilgi bankasında olmayan konular için resmî kaynak araştırması.
// Yalnız *.gov.tr sayfaları okunur. Aday listesi: Aile Bakanlığı S.S.S. konuları,
// son haber/duyurular ve aşağıdaki sabit sayfalar. Modeli index.ts çağırır.

// deno-lint-ignore no-explicit-any
type Any = any;
export type Web = { id: string; url: string; title: string; date: string; text: string; haber?: boolean; ad?: string };

const UA = "EngelsizClubContentCollector/1.0 (+https://engelsizclub.com)";
const BASE = "https://www.aile.gov.tr";
const LISTS = ["/sss/", "/haberler/", "/duyurular/", "/eyhgm/haberler/", "/sygm/haberler/"];
/** Haber listesinden düşmüş ama sık sorulan konular. */
const FIXED = [
  "/btgmd/haberler/ailekart-araciligiyla-hak-sahiplerine-56-milyar-lirayi-askin-kaynak-aktarildi/",
  "/haberler/aile-kart-uygulamasiyla-sosyal-yardimlarda-yeni-donem-basladi/",
];
const AYLAR = ["ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık"];
const FRESH_DAYS = 365;

export function isOfficial(u: string): boolean {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && !x.port && !x.username && x.hostname.endsWith(".gov.tr");
  } catch {
    return false;
  }
}

function decode(s: string) {
  return s.replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (m, h, d) => {
    const c = h ? parseInt(h, 16) : Number(d);
    return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m;
  }).replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
function plain(html: string) {
  return decode(
    html.replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|nav|footer|header)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|h[1-6]|li|div|tr)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "),
  ).replace(/[ \t\r]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

async function get(url: string): Promise<{ html: string; url: string }> {
  let u = url;
  for (let hop = 0; hop < 4; hop++) { // yönlendirme resmî site dışına çıkmasın
    if (!isOfficial(u)) throw new Error("resmî adres değil");
    const r = await fetch(u, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) {
      await r.body?.cancel();
      u = new URL(loc, u).href;
      continue;
    }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const type = r.headers.get("content-type") ?? "";
    if (!/html|text\/plain/i.test(type)) throw new Error("metin sayfası değil");
    const bin = new Uint8Array(await r.arrayBuffer());
    const head = new TextDecoder("latin1").decode(bin.subarray(0, 3000)) + type;
    return { html: new TextDecoder(/windows-1254|iso-8859-9/i.test(head) ? "windows-1254" : "utf-8").decode(bin.subarray(0, 1_500_000)), url: u };
  }
  throw new Error("çok fazla yönlendirme");
}

/** Sayfanın adı, (yalnız haber/duyuruda) yayın tarihi ve asıl metni. Eski ya da tarihsiz sayfadaki TL tutarları silinir. */
export function parsePage(html: string, url: string, now = Date.now()): Omit<Web, "id"> {
  const title = decode(html.match(/property="og:title" content="([^"]*)"/)?.[1] ?? html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "")
    .replace(/\s+/g, " ").trim().slice(0, 160);
  let date = "";
  const at = html.search(/class="[^"]*\bdate-place\b/);
  if (at > 0 && /\/(haberler|duyurular)\//.test(url)) {
    const m = decode(html.slice(at, at + 600)).match(/(\d{1,2})\s+(\p{L}+)\s+(\d{4})/u);
    const ay = m ? AYLAR.indexOf(m[2].toLocaleLowerCase("tr")) + 1 : 0;
    if (m && ay) date = `${m[3]}-${String(ay).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  let text = plain(at > 0 ? "<i " + html.slice(at) : html.replace(/<head[\s\S]*?<\/head>/i, ""));
  if (at <= 0) {
    const soru = text.search(/Soru\s*\d+\s*[:.\-]/);
    if (soru > 0) text = text.slice(soru);
  }
  text = text.replace(/\n\s*Paylaş\s*(\n[\s\S]*)?$/, "").trim();
  const fresh = !!date && now - Date.parse(date) < FRESH_DAYS * 86400_000;
  if (!fresh) {
    text = text.replace(/\d[\d.,]*(?:\s*(?:bin|milyon|milyar|\d[\d.,]*))*\s*(?:TL|₺|lira\p{L}*|Türk Lirası\p{L}*)(?!\p{L})/giu, "[tutar güncel olmayabilir]");
  }
  return { url, title, date, text: text.slice(0, 9000) };
}

export async function readOfficial(urls: string[]): Promise<Web[]> {
  const out = await Promise.all(urls.slice(0, 3).map(async (u) => {
    try {
      const p = await get(u);
      const w = parsePage(p.html, p.url);
      return w.text.length > 120 ? w : null;
    } catch (e) {
      console.error("kaynak", u.slice(0, 140), String(e).slice(0, 100));
      return null;
    }
  }));
  return out.filter(Boolean).map((w: Any, i) => ({ id: `web:${i + 1}`, ...w }));
}

export function linksOf(html: string, base: string): { url: string; title: string }[] {
  const out = new Map<string, { url: string; title: string }>();
  for (const m of html.matchAll(/href="(\/(?:[a-z]+\/)?(?:sss|haberler|duyurular)\/[^"?#]+)"/gi)) {
    const path = m[1].replace(/\/$/, "");
    const slug = path.split("/").pop()!;
    if (/sehit-yakinlari|\.(pdf|docx?|jpe?g|png)$/i.test(path) || slug.length < 5) continue;
    const url = new URL(path + "/", base).href;
    out.set(url, { url, title: `${path.includes("/sss/") ? "S.S.S." : "Haber"}: ${slug.replace(/-/g, " ")}` });
  }
  return [...out.values()];
}

/** Modelin seçim yapacağı resmî sayfa listesi. */
export async function candidates() {
  const all = new Map<string, { url: string; title: string }>();
  for (const l of linksOf(FIXED.map((p) => `href="${p}"`).join(" "), BASE)) all.set(l.url, l);
  await Promise.all(LISTS.map(async (p) => {
    try {
      const { html } = await get(BASE + p);
      for (const l of linksOf(html, BASE)) all.set(l.url, l);
    } catch (e) {
      console.error("liste", p, String(e).slice(0, 100));
    }
  }));
  return [...all.values()].slice(0, 260);
}


// ---------------------------------------------------------------- kaynak-bot: ilgili kurumun sayfası/PDF'i ve haberin aslı

/** Bazı kurumlar Tokyo'dan gelen isteği reddettiği için Frankfurt'ta çalıştırılır. Okunamazsa eski davranışla devam edilir. */
async function kaynakBot(body: Record<string, unknown>, key: string): Promise<Any> {
  try {
    const r = await fetch(`${(Deno.env.get("SUPABASE_URL") ?? "").trim().replace(/\/$/, "")}/functions/v1/kaynak-bot`, {
      method: "POST", signal: AbortSignal.timeout(75_000), headers: { "Content-Type": "application/json", "x-story-key": key, "x-region": "eu-central-1" }, body: JSON.stringify(body),
    });
    return r.ok ? await r.json() : {};
  } catch (e) { console.error("kaynak-bot", String(e).slice(0, 120)); return {}; }
}
export async function kaynakBul(idea: Any, key: string): Promise<{ resmi: Web[]; haber: Web[] }> {
  const j = await kaynakBot({ action: "bul", baslik: idea.title, not: idea.note ?? "", url: idea.url ?? "" }, key);
  const al = (l: Any, haber: boolean) => (Array.isArray(l) ? l : []).map((b: Any) => ({ id: "", url: b.url, title: b.title, date: b.date, text: b.text, ad: b.ad, ...(haber ? { haber } : {}) }));
  return { resmi: al(j.resmi, false), haber: al(j.haber, true) };
}
/** Adminin gönderdiği linkler (haber linki de olur, haber olarak işaretlenir). */
export async function linkOku(urls: string[], baslik: string, key: string): Promise<Web[]> {
  if (!urls.length) return [];
  const j = await kaynakBot({ action: "oku", urls, baslik }, key);
  return (Array.isArray(j.belgeler) ? j.belgeler : []).map((b: Any) => ({ id: "", url: b.url, title: b.title, date: b.date, text: b.text, ad: b.ad, ...(b.resmi ? {} : { haber: true }) }));
}
/** Aynı sayfayı bir kez alır, kimlikleri sırayla verir. */
export const birlestir = (l: Web[]) => [...new Map(l.map((w) => [w.url || w.text, w])).values()].map((w, i) => ({ ...w, id: `web:${i + 1}` }));
