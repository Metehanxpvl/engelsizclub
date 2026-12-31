// Google Haberler ve Google Trends RSS okuyucusu. Biri okunamazsa diğerleri devam eder.
import { kategoriBul, type Kat, kokler, benzerlik, kucuk } from "./kural.ts";

export const UA = "EngelsizClubContentCollector/1.0 (+https://engelsizclub.com)";
const HABER = (q: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=tr&gl=TR&ceid=TR:tr`;
const SORGU: Record<string, string> = {
  "Haberler: SGK/Emeklilik": "(SGK OR SSK OR emekli OR borçlanma) when:7d",
  "Haberler: Sağlık/GSS": '(GSS OR MHRS OR "sağlık bakanlığı" OR "ilaç raporu") when:7d',
  "Haberler: Sosyal yardım/Hak": '("sosyal yardım" OR "evde bakım" OR "tüketici hakem" OR "kıdem tazminatı") when:7d',
  "Haberler: Engelli hakları": '("engelli maaşı" OR "ÖTV muafiyeti" OR "engelli hakları") when:7d',
  "Haberler: Engelli gündemi": '(engelli OR "özel gereksinimli" OR EKPSS OR ÇÖZGER OR otizm) when:7d',
  "Haberler: Günlük hayat": '("e-Devlet" OR ehliyet OR "trafik cezası" OR "doğal gaz desteği" OR "araç muayene") when:7d',
  "Haberler: Tüketici/vergi/kira": '("kira artışı" OR "gelir vergisi" OR MTV OR "kredi kartı" OR "tüketici hakları") when:7d',
  "Haberler: Aile ve gençler": '("doğum izni" OR "doğum yardımı" OR KYK OR TOKİ OR "evlilik kredisi") when:7d',
};
const TRENDS = "https://trends.google.com/trending/rss?geo=TR";

export type Haber = { baslik: string; url: string; kaynak: string; t: number; trafik?: string };
/** Aynı konuyu anlatan haberler tek aday olur. */
export type Aday = { tip: "haber" | "trend" | "rg" | "kurum" | "ig"; oran?: number; kat: Kat; baslik: string; haberler: Haber[]; metin?: string; uyari?: string[]; tamMetin?: boolean };

const coz = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();
const al = (x: string, e: string) => coz(x.match(new RegExp(`<${e}\\b[^>]*>([\\s\\S]*?)</${e}>`))?.[1] ?? "");
const ogeler = (xml: string) => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);

export function haberCoz(xml: string): Haber[] {
  return ogeler(xml).map((x) => {
    const kaynak = al(x, "source");
    let baslik = al(x, "title");
    if (kaynak && baslik.endsWith(` - ${kaynak}`)) baslik = baslik.slice(0, -kaynak.length - 3);
    return { baslik: baslik.trim(), url: al(x, "link"), kaynak, t: Date.parse(al(x, "pubDate")) || 0 };
  }).filter((h) => h.baslik && h.url);
}
/** Trend aramaları: arama ifadesi ve altındaki haberler. */
export function trendCoz(xml: string): { arama: string; trafik: string; haberler: Haber[] }[] {
  return ogeler(xml).map((x) => {
    const trafik = al(x, "ht:approx_traffic"), t = Date.parse(al(x, "pubDate")) || 0;
    return {
      arama: al(x, "title"), trafik,
      haberler: [...x.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/g)].map((m) => ({ baslik: al(m[1], "ht:news_item_title"), url: al(m[1], "ht:news_item_url"), kaynak: al(m[1], "ht:news_item_source"), t, trafik }))
        .filter((h) => h.baslik && /^https?:/.test(h.url)),
    };
  });
}
/** Trend listesinden kapsamdakileri aday yapar. */
export const trendAday = (l: ReturnType<typeof trendCoz>): Aday[] => l.flatMap((t) => {
  const kat = kategoriBul(`${t.arama} ${t.haberler.map((h) => h.baslik).join(" ")}`);
  return kat && t.haberler.length ? [{ tip: "trend" as const, kat, baslik: `${t.arama}: ${t.haberler[0].baslik}`, haberler: t.haberler }] : [];
});

const MAGAZIN = /burç|maç |fenerbahçe|galatasaray|beşiktaş|vefat|hayatını kaybet|cinayet|yangın|kaza yap|iş kazası|öldür|dehşet|bıçakla|gözaltı|tutuklan|ziyaret et|nöbetçi eczane/u;
/** Haberleri konu konu birleştirir; çok kaynakta geçen konu öne çıkar. */
export function kumele(l: Haber[], enCok = 60, katBasi = 12): Aday[] {
  const g: { k: Set<string>; a: Aday }[] = [];
  const gorulen = new Set<string>();
  for (const h of [...l].sort((a, b) => b.t - a.t)) {
    const kat = kategoriBul(h.baslik);
    if (!kat || gorulen.has(h.url) || MAGAZIN.test(kucuk(h.baslik))) continue;
    gorulen.add(h.url);
    const k = kokler(h.baslik);
    const e = g.find((x) => benzerlik(k, x.k) >= 0.6);
    if (e) e.a.haberler.push(h); else g.push({ k, a: { tip: "haber", kat, baslik: h.baslik, haberler: [h] } });
  }
  const guc = (a: Aday) => new Set(a.haberler.map((h) => h.kaynak)).size * 2 - (Date.now() - a.haberler[0].t) / 86400_000;
  const say: Record<string, number> = {};
  return g.map((x) => x.a).sort((a, b) => guc(b) - guc(a)).filter((a) => (say[a.kat] = (say[a.kat] ?? 0) + 1) <= katBasi).slice(0, enCok);
}

export async function xmlAl(url: string): Promise<string> {
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.text();
}
export async function haberTara(): Promise<{ haberler: Haber[]; trendler: Aday[]; hatalar: string[] }> {
  const haberler: Haber[] = [], hatalar: string[] = [];
  let trendler: Aday[] = [];
  const dene = async (ad: string, f: () => Promise<void>) => { try { await f(); } catch (e) { hatalar.push(ad); console.error("kaynak", ad, String(e).slice(0, 120)); } };
  await Promise.all([
    ...Object.entries(SORGU).map(([ad, q]) => dene(ad, async () => {
      const l = haberCoz(await xmlAl(HABER(q)));
      if (!l.length) throw new Error("boş liste");
      haberler.push(...l);
    })),
    dene("Google Trends", async () => { trendler = trendAday(trendCoz(await xmlAl(TRENDS))); }),
  ]);
  return { haberler, trendler, hatalar };
}
/** İçerik üretirken konunun güncel haber başlıkları. */
export const konuHaberleri = async (konu: string): Promise<Haber[]> =>
  haberCoz(await xmlAl(HABER(`${konu.replace(/["()]/g, " ").split(/\s+/).slice(0, 7).join(" ")} when:30d`))).slice(0, 12);
