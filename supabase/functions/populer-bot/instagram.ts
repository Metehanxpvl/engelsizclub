// Takip listesindeki Instagram sayfalarında (bot_state.trend_accounts) son 7 günde öne çıkan hak ve kanun gönderileri.
// Gönderi yalnız KONU FİKRİDİR, kaynak değildir: içindeki rakamlar kanıt sayılmaz, içerik haber ve resmî metinden hazırlanır.
import { type Any, getState, ig, IG_USER_ID, kisa } from "./ortak.ts";
import { kategoriBul, kucuk } from "./kural.ts";
import type { Aday } from "./feeds.ts";

const GUN = 86400_000, KAT = 1.5, SAYFA_BASI = 2, EN_COK = 14;
const REKLAM = /çekiliş|indirim kodu|kampanya kodu|kayıtlarımız|kontenjan(?:ımız)? sınırlı|doğum günü|başsağlığı|vefat/u;
export const igMi = (url: unknown) => /^https?:\/\/(?:www\.)?instagram\.com\//i.test(String(url ?? ""));

const ilgi = (m: Any) => (Number(m.like_count) || 0) + 3 * (Number(m.comments_count) || 0);
const orta = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;

/** Bir sayfanın gönderilerinden, kendi ortalamasının üstünde ilgi gören ve kapsamdaki konular. */
export function igAday(hesap: string, media: Any[], simdi = Date.now()): Aday[] {
  const eski = media.filter((m) => simdi - Date.parse(m.timestamp) > 2 * GUN).map(ilgi);
  const taban = orta(eski.length >= 5 ? eski : media.map(ilgi));
  if (!taban) return [];
  return media.flatMap((m) => {
    const metin = String(m.caption ?? "").replace(/#[\p{L}\p{N}_]+/gu, " ").replace(/\s+/g, " ").trim();
    const t = Date.parse(m.timestamp), oran = ilgi(m) / taban;
    // Yabancı sayfalar da listede: Türkçe harf içermeyen metin alınmaz.
    if (simdi - t > 7 * GUN || oran < KAT || metin.length < 20 || !/[çğışöüİ]/u.test(metin) || REKLAM.test(kucuk(metin))) return [];
    const kat = kategoriBul(metin.slice(0, 400));
    return kat ? [{ tip: "ig" as const, kat, oran, baslik: kisa(metin, 120), metin: kisa(metin, 500), haberler: [{ baslik: kisa(metin, 200), url: m.permalink, kaynak: `@${hesap}`, t }] }] : [];
  }).sort((a, b) => b.oran - a.oran).slice(0, SAYFA_BASI);
}

export async function igTara(): Promise<{ adaylar: Aday[]; hesap: number; hatalar: string[] }> {
  const l = ((await getState("trend_accounts"))?.list ?? []) as string[];
  const out: Aday[] = [], son = Date.now() + 35_000;
  let okunan = 0;
  for (let i = 0; i < l.length && Date.now() < son; i += 8) {
    await Promise.all(l.slice(i, i + 8).map(async (u) => {
      try {
        const j = await ig(IG_USER_ID, { fields: `business_discovery.username(${u}){username,media.limit(25){caption,like_count,comments_count,permalink,timestamp}}` });
        out.push(...igAday(u, j.business_discovery?.media?.data ?? []));
        okunan++;
      } catch (e) { console.error("instagram", u, String(e).slice(0, 120)); }
    }));
  }
  const eksik = l.length - okunan;
  return { adaylar: out.sort((a, b) => (b.oran ?? 0) - (a.oran ?? 0)).slice(0, EN_COK), hesap: okunan, hatalar: eksik ? [`${eksik} Instagram sayfası`] : [] };
}
