// Engelsiz Admin — Kaynak bulucu. Karusel botu bilgi bankasında bulamadığı konuyu buraya sorar.
//
// Mesaj atmaz, veritabanına yazmaz, yapay zekâ kullanmaz: konunun haberini yayıncının kendi sitesinden, sonra
// ilgili kurumun gov.tr sayfasını (PDF dahil) okur ve metinleri döndürür.
// Bazı kurumlar Tokyo'dan gelen isteği reddettiği için x-region: eu-central-1 ile çağrılır.
//
// { action: "bul", baslik, not, url }  → { ok, resmi: Belge[], haber: Belge[], iz: string[] }
import { extractText, getDocumentProxy } from "https://esm.sh/unpdf@0.12.1";
import { KEY } from "./config.ts";
import { type Bag, baglar, benzer, coz, duz, haberMetni, haberRss, ilgili, kapsam, kokler, kurumSec } from "./metin.ts";

const UA = "EngelsizClubContentCollector/1.0 (+https://engelsizclub.com)";
type Belge = { url: string; title: string; date: string; text: string; ad: string };
const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

function izinli(u: string, yalnizResmi = false) {
  try {
    const x = new URL(u);
    return /^https?:$/.test(x.protocol) && !x.port && !x.username && /\.[a-z]{2,}$/i.test(x.hostname) && !/(^|\.)(localhost|local|internal|supabase\.co)$/i.test(x.hostname) && (!yalnizResmi || (x.protocol === "https:" && x.hostname.endsWith(".gov.tr")));
  } catch { return false; }
}
async function al(url: string, ms: number, resmi = false): Promise<{ bin: Uint8Array; tip: string; url: string }> {
  let u = url;
  for (let i = 0; i < 5; i++) {
    if (!izinli(u, resmi)) throw new Error("izinsiz adres");
    const r = await fetch(u, { headers: { "user-agent": UA, accept: "text/html,application/xml,application/pdf" }, redirect: "manual", signal: AbortSignal.timeout(ms) });
    const l = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && l) { await r.body?.cancel(); u = new URL(l, u).href; continue; }
    if (!r.ok) { await r.body?.cancel(); throw new Error(`HTTP ${r.status}`); }
    if (Number(r.headers.get("content-length") ?? 0) > 12_000_000) { await r.body?.cancel(); throw new Error("dosya çok büyük"); }
    return { bin: new Uint8Array(await r.arrayBuffer()), tip: r.headers.get("content-type") ?? "", url: u };
  }
  throw new Error("çok fazla yönlendirme");
}
async function sayfa(url: string, ms = 12_000, resmi = false) {
  const a = await al(url, ms, resmi);
  const bas = new TextDecoder("latin1").decode(a.bin.subarray(0, 3000)) + a.tip;
  const h = new TextDecoder(/windows-1254|iso-8859-9/i.test(bas) ? "windows-1254" : "utf-8").decode(a.bin.subarray(0, 2_500_000));
  if (/<title>\s*Request Rejected/i.test(h)) throw new Error("site isteği reddetti");
  return { h, url: a.url };
}
const og = (h: string) => coz(h.match(/property="og:title"\s+content="([^"]*)"/i)?.[1] ?? h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 160);

/** Yayıncının kendi sitesinde aynı başlıklı haberi bulur ve okur. */
async function yayincidan(site: string, baslik: string): Promise<{ url: string; text: string } | null> {
  const kok = new URL(site).origin;
  let harita: string[] = [];
  try { harita = [...(await sayfa(`${kok}/robots.txt`, 5000)).h.matchAll(/^sitemap:\s*(\S+)/gim)].map((m) => m[1]).filter((u) => /news|haber|google/i.test(u)).slice(0, 2); } catch { /* yok */ }
  const yer = [...new Set([`${kok}/rss`, `${kok}/`, ...harita, `${kok}/sitemap-news.xml`, `${kok}/rss.xml`, `${kok}/feed`])];
  for (let i = 0; i < yer.length; i += 3) {
    const l: Bag[] = (await Promise.all(yer.slice(i, i + 3).map(async (u) => { try { const s = await sayfa(u, 8000); return baglar(s.h, s.url); } catch { return []; } }))).flat();
    const en = l.filter((x) => new URL(x.url).hostname.replace(/^www\./, "") === new URL(kok).hostname.replace(/^www\./, "")).map((x) => ({ x, p: benzer(baslik, x.baslik) })).sort((a, b) => b.p - a.p)[0];
    if (en && en.p >= 0.6) { try { const s = await sayfa(en.x.url); const text = haberMetni(s.h); if (text) return { url: s.url, text }; } catch { /* sıradaki */ } }
  }
  return null;
}
async function haberBul(baslik: string, url: string, iz: string[]): Promise<Belge[]> {
  const out: Belge[] = [];
  if (url && izinli(url) && !/(^|\.)(google|instagram|facebook)\.com$/.test(new URL(url).hostname) && !new URL(url).hostname.endsWith(".gov.tr")) {
    try { const s = await sayfa(url), t = haberMetni(s.h); if (t) out.push({ url: s.url, title: og(s.h), date: "", text: t, ad: new URL(s.url).hostname.replace(/^www\./, "") }); } catch (e) { iz.push(`link: ${String(e).slice(0, 60)}`); }
  }
  try {
    const q = baslik.replace(/["()…!?:]/g, " ").split(/\s+/).filter(Boolean).slice(0, 7).join(" ");
    const l = haberRss((await sayfa(`https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:60d")}&hl=tr&gl=TR&ceid=TR:tr`)).h);
    const konu = kokler(baslik), gorulen = new Set(out.map((x) => x.ad));
    const sec = l.map((x, i) => ({ ...x, i, p: kapsam(konu, kokler(x.baslik)) })).filter((x) => x.p >= 0.5 && !x.site.includes(".gov.tr")).sort((a, b) => b.p - a.p || a.i - b.i)
      .filter((x) => { const h = new URL(x.site).hostname; return gorulen.has(h) ? false : !!gorulen.add(h); }).slice(0, 7);
    iz.push(`haber araması: ${l.length}, uygun: ${sec.length}`);
    const okunan = await Promise.all(sec.map(async (x) => {
      try { const r = await yayincidan(x.site, x.baslik); if (!r) iz.push(`${x.yayin}: bulunamadı`); return r ? { url: r.url, title: x.baslik, date: x.tarih, text: r.text, ad: x.yayin } : null; } catch (e) { iz.push(`${x.yayin}: ${String(e).slice(0, 50)}`); return null; }
    }));
    out.push(...okunan.filter((x) => !!x));
  } catch (e) { iz.push(`haber: ${String(e).slice(0, 80)}`); }
  return out.slice(0, 3);
}

async function pdf(bin: Uint8Array) {
  const d = await getDocumentProxy(bin);
  const { text } = await extractText(d, { mergePages: true });
  return String(text).replace(/\s+/g, " ").trim();
}
/** Kurumun sayfalarında konuya en yakın sayfa ve PDF'ler (iki adım derine bakar). */
async function resmiBul(baslik: string, metin: string, son: number, iz: string[]): Promise<Belge[]> {
  const konu = kokler(baslik), genis = kokler(metin.slice(0, 2500)), out: Belge[] = [];
  const puan = (b: Bag) => { let u = b.url; try { u = decodeURIComponent(u); } catch { /* olduğu gibi */ } const k = kokler(`${b.baslik} ${u.replace(/([a-zçğıöşü])([A-ZÇĞİÖŞÜ])/g, "$1 $2").split("/").slice(3).join(" ").replace(/[-_.]/g, " ")}`); let g = 0; for (const x of k) if (genis.has(x)) g++; return kapsam(konu, k) * 3 + Math.min(g, 4) * 0.35; };
  await Promise.all(kurumSec(baslik, metin).map(async (kr) => {
    const gorulen = new Set<string>();
    const oku = async (u: string) => {
      if (gorulen.has(u) || Date.now() > son) return [];
      gorulen.add(u);
      try {
        if (/\.pdf(\?|$)/i.test(u)) {
          const a = await al(u, 15_000, true), t = await pdf(a.bin);
          if (t.length > 200) { const s = kapsam(konu, kokler(t)); iz.push(`${kr.ad} pdf ${s.toFixed(2)} ${u.split("/").pop()}`); if (s >= 0.6) out.push({ url: a.url, title: `${kr.ad}: ${decodeURIComponent(a.url.split("/").pop()!.split("?")[0])}`, date: "", text: ilgili(t, new Set([...konu]), 8000), ad: kr.ad }); }
          return [];
        }
        const s = await sayfa(u, 15_000, true), t = duz(s.h.replace(/<head[\s\S]*?<\/head>/i, ""));
        const p = kapsam(konu, kokler(t));
        if (!kr.url.includes(u) && t.length > 400 && p >= 0.75) out.push({ url: s.url, title: og(s.h) || kr.ad, date: "", text: ilgili(t, konu), ad: kr.ad });
        const l = baglar(s.h, s.url).filter((b) => izinli(b.url, true) && !/\.(docx?|xlsx?|jpe?g|png|zip)(\?|$)/i.test(b.url));
        iz.push(`${kr.ad} ${new URL(u).pathname.slice(0, 50)}: ${l.length} bağ, ${p.toFixed(2)}`);
        return l;
      } catch (e) { iz.push(`${kr.ad} ${u.slice(0, 80)}: ${String(e).slice(0, 60)}`); return []; }
    };
    let hav = (await Promise.all(kr.url.map(oku))).flat();
    for (let adim = 0; adim < 2 && Date.now() < son; adim++) {
      const sec = [...new Map(hav.map((b) => [b.url, b])).values()].filter((b) => !gorulen.has(b.url)).map((b) => ({ b, p: puan(b) })).filter((x) => x.p >= 0.7).sort((a, b) => b.p - a.p).slice(0, 5);
      if (!sec.length) break;
      hav = (await Promise.all(sec.map((x) => oku(x.b.url)))).flat();
    }
  }));
  return out.map((b) => ({ b, p: kapsam(konu, kokler(b.text)) })).sort((a, b) => b.p - a.p).slice(0, 3).map((x) => x.b);
}

Deno.serve(async (req) => {
  if (req.method !== "POST" || !KEY || req.headers.get("x-story-key") !== KEY) return json(403, { ok: false });
  const b = await req.json().catch(() => ({}));
  if (b.action !== "bul" || !b.baslik) return json(400, { ok: false });
  const bas = Date.now(), iz: string[] = [`bölge ${Deno.env.get("SB_REGION") ?? "?"}`];
  const baslik = String(b.baslik).slice(0, 200), not = String(b.not ?? "").slice(0, 2000);
  const haber = await haberBul(baslik, String(b.url ?? ""), iz);
  const resmi = await resmiBul(baslik, [not, ...haber.map((h) => h.text)].join("\n"), bas + 60_000, iz).catch((e) => { iz.push(String(e).slice(0, 100)); return []; });
  iz.push(`${Date.now() - bas} ms`);
  console.log(baslik, iz.join(" | ").slice(0, 1500));
  return json(200, { ok: true, resmi, haber, iz });
});
