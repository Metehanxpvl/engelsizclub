// Saf metin işleri (ağ yok): HTML/RSS çözme, başlık benzerliği, kurum seçimi.
const HARF: Record<string, string> = { ccedil: "ç", Ccedil: "Ç", ouml: "ö", Ouml: "Ö", uuml: "ü", Uuml: "Ü", nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", hellip: "…", amp: "&" };
export const coz = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (m, h, d) => { const c = h ? parseInt(h, 16) : Number(d); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; })
  .replace(/&([a-z]+);/gi, (m, a) => HARF[a] ?? m);
export const duz = (h: string) => coz(h.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe|aside)\b[\s\S]*?<\/\1>/gi, " ")
  .replace(/<\/(p|h[1-6]|li|div|tr)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t\r\u00a0]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
export const kucuk = (s: string) => s.toLocaleLowerCase("tr");

const BOS = new Set("için olan ile veya daha çok yeni oldu olacak neden nasıl nedir hangi kaç tüm bir ve bu da de mi mı son gün 2026 2027 müjde açıklandı başladı avantajı hakkında detayları gerekenler özel gereksinimli".split(" "));
/** Başlığın anlamlı köklerinin kümesi (Türkçe ekler için ilk 5 harf). */
export const kokler = (s: string) => new Set((kucuk(s).replace(/['’]\p{L}+/gu, "").match(/[\p{L}\d]+/gu) ?? []).filter((w) => !BOS.has(w) && (w.length > 2 || /^\d+$/.test(w))).map((w) => w.slice(0, 5)));
/** a'daki köklerin kaçı b'de var (0-1). */
export function kapsam(a: Set<string>, b: Set<string>) { if (!a.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / a.size; }
export const benzer = (x: string, y: string) => { const a = kokler(x), b = kokler(y); return Math.min(kapsam(a, b), kapsam(b, a)); };

export type Bag = { url: string; baslik: string };
export function haberRss(xml: string): { baslik: string; yayin: string; site: string; tarih: string }[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const al = (e: string) => coz(m[1].match(new RegExp(`<${e}\\b[^>]*>([\\s\\S]*?)</${e}>`))?.[1] ?? "").trim();
    const yayin = al("source"), site = coz(m[1].match(/<source\b[^>]*url="([^"]+)"/)?.[1] ?? "");
    let baslik = al("title").replace(/^\uFEFF/, "");
    if (yayin && baslik.endsWith(` - ${yayin}`)) baslik = baslik.slice(0, -yayin.length - 3);
    const t = Date.parse(al("pubDate"));
    return { baslik, yayin, site, tarih: t ? new Date(t + 3 * 3600_000).toISOString().slice(0, 10) : "" };
  }).filter((x) => x.baslik && x.site);
}
/** Yayıncının RSS'i, haber site haritası ya da ana sayfasındaki haber bağlantıları. */
export function baglar(govde: string, taban: string): Bag[] {
  const out = new Map<string, string>();
  const ekle = (u: string, b: string) => { try { const x = new URL(coz(u).trim(), taban); x.hash = ""; b = duz(b).replace(/\s+/g, " "); if (/^https?:$/.test(x.protocol) && b.length > (out.get(x.href)?.length ?? 3)) out.set(x.href, b); } catch { /* bozuk adres */ } };
  if (/<(rss|feed|urlset)\b/i.test(govde.slice(0, 1500))) {
    for (const m of govde.matchAll(/<(item|entry|url)>([\s\S]*?)<\/\1>/g)) {
      const u = m[2].match(/<(?:link|loc)>([\s\S]*?)<\/(?:link|loc)>/)?.[1] ?? m[2].match(/<link\b[^>]*href="([^"]+)"/)?.[1];
      const b = m[2].match(/<(?:news:)?title\b[^>]*>([\s\S]*?)<\/(?:news:)?title>/)?.[1] ?? "";
      if (u) ekle(u, coz(b) || (u.split("/").filter(Boolean).pop() ?? "").replace(/-/g, " "));
    }
  } else {
    for (const m of govde.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const u = m[1].match(/href=["']([^"'#]+)["']/i)?.[1];
      if (u) { ekle(u, m[2]); ekle(u, m[1].match(/title=["']([^"']+)["']/i)?.[1] ?? ""); }
    }
  }
  return [...out].map(([url, baslik]) => ({ url, baslik }));
}
/** Haber metni: başlıktan sonraki asıl yazı. */
export function haberMetni(html: string): string {
  const ld = html.match(/"articleBody"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1];
  if (ld && ld.length > 400) { try { return duz(JSON.parse(`"${ld}"`)).slice(0, 6000); } catch { /* bozuk */ } }
  const art = html.match(/<article\b[\s\S]*?<\/article>/i)?.[0];
  if (art) { const t = duz(art); if (t.length > 400) return t.slice(0, 6000); }
  const p = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => duz(m[1])).filter((x) => x.length > 60).join("\n");
  return p.length > 300 ? p.slice(0, 6000) : "";
}

export type Kurum = { ad: string; ara: RegExp; url: string[]; rehber?: string; rehberAra?: RegExp };
export const KURUMLAR: Kurum[] = [
  { ad: "TKDK", ara: /tkdk|ıpard|ipard|kırsal kalkınma/u, url: ["https://www.tkdk.gov.tr/"] },
  { ad: "İŞKUR", ara: /işkur|iş kur|kendi işini kur|işbaşı eğitim|işsizlik (?:maaş|ödene)|ekpss|engelli (?:memur|personel|istihdam)/u, url: ["https://www.iskur.gov.tr/duyurular/", "https://www.iskur.gov.tr/haberler/", "https://www.iskur.gov.tr/"], rehber: "https://www.iskur.gov.tr/is-arayan/aktif-isgucu-programlari/engelli-ve-eski-hukumlu-projeleri/", rehberAra: /engelli.*(?:hibe|iş|proje|destek)|(?:hibe|iş|proje|destek).*engelli/u },
  { ad: "KOSGEB", ara: /kosgeb|girişimci/u, url: ["https://www.kosgeb.gov.tr/"] },
  { ad: "SGK", ara: /sgk|ssk|bağ-?kur|emekli|prim|borçlanma|rapor ücreti|fark ücreti|\bsut\b|yoğun bakım|küvöz|medikal/u, url: ["https://www.sgk.gov.tr/Duyuru", "https://www.sgk.gov.tr/"] },
  { ad: "Gelir İdaresi", ara: /vergi|mtv|ötv|kdv|muafiyet/u, url: ["https://www.gib.gov.tr/"] },
  { ad: "Ticaret Bakanlığı", ara: /gümrük|ithal|yurt ?dışından|tüketici/u, url: ["https://ticaret.gov.tr/"] },
  { ad: "MEB", ara: /\bbep\b|bireyselleştirilmiş|özel eğitim|okul|öğrenci|öğretmen|servis|ram\b|meb\b/u, url: ["https://orgm.meb.gov.tr/", "https://www.meb.gov.tr/"] },
  { ad: "Sağlık Bakanlığı", ara: /sağlık bakanlığı|hastane|ilaç|mhrs|çözger|tedavi|aşı\b/u, url: ["https://www.saglik.gov.tr/"] },
  { ad: "Çalışma Bakanlığı", ara: /asgari ücret|kıdem|işçi hak|çalışma bakanlığı/u, url: ["https://www.csgb.gov.tr/"] },
];
/** Haber bir kurumun adını veriyorsa yalnız o kurumlar; yoksa konunun alanına uyan kurumlar. */
export const kurumSec = (baslik: string, not: string, haber = "") => {
  const b = kucuk(baslik), n = kucuk(not), h = kucuk(`${baslik} ${not} ${haber}`);
  const ad = (k: Kurum) => (h.split(kucuk(k.ad)).length - 1) + (k.ad === "TKDK" ? (h.match(/[iı]pard/gu) ?? []).length : 0);
  const adli = KURUMLAR.map((k) => ({ k, p: ad(k) })).filter((x) => x.p).sort((x, y) => y.p - x.p);
  if (adli.length) return adli.slice(0, 2).map((x) => x.k);
  return KURUMLAR.map((k) => ({ k, p: (k.ara.test(b) ? 2 : 0) + (k.ara.test(n) ? 1 : 0) })).filter((x) => x.p).sort((x, y) => y.p - x.p).slice(0, 3).map((x) => x.k);
};
/** Uzun belgede konuyla ilgili bölümler (baş kısım + kökleri en çok içeren parçalar, sırası korunur). */
export function ilgili(metin: string, konu: Set<string>, sinir = 8000): string {
  if (metin.length <= sinir) return metin;
  const boy = 900, p: { i: number; t: string; s: number }[] = [];
  for (let i = 0; i * boy < metin.length; i++) { const t = metin.slice(i * boy, (i + 1) * boy); p.push({ i, t, s: i === 0 ? 9 : kapsam(konu, kokler(t)) }); }
  return p.sort((a, b) => b.s - a.s).slice(0, Math.floor(sinir / boy)).sort((a, b) => a.i - b.i).map((x) => x.t).join("\n[…]\n");
}
