// Radarın yapay zekâ kullanmayan kısmı: eleme, kaynak sınıfı, tekilleştirme, kurala bağlı puanlar.
export type Ham = { ref: string; title: string; summary: string; source_name: string; url: string; category: string; published_at: string | null; seen_at: string };
export type Sinif = "resmi" | "ulusal" | "yerel" | "zayif";
export type Kaynak = { ad: string; url: string; sinif: Sinif; tarih: string | null };
export type Konu = { title: string; summary: string; sources: Kaynak[]; published_at: string | null; refs: string[]; stems: Set<string>; id?: number };

export const kucuk = (s: string) => String(s ?? "").toLocaleLowerCase("tr").normalize("NFC");
const sade = (s: string) => kucuk(s).replace(/[âîû]/g, (c) => ({ "â": "a", "î": "i", "û": "u" }[c]!));

const ILGILI = new RegExp([
  "engelli", "engelsiz", "özel gereksinim", "özel eğitim", "otizm", "otistik", "serebral palsi", "down sendrom", "(?<!\\p{L})sma(?!\\p{L})", "(?<!\\p{L})dmd(?!\\p{L})",
  "nadir hastalık", "kas hastalı", "epilepsi", "tekerlekli sandalye", "akülü", "ortez", "protez", "işitme (cihaz|kayb)", "koklear", "görme engel", "işaret dili",
  "erişilebilir", "rehabilitasyon", "fizik tedavi", "fizyoterap", "ergoterap", "dil ve konuşma terap", "evde bakım", "bakım (yardım|maaş|aylığ|parası)",
  "ötv (muaf|istisna)", "ötv['’]?siz", "ekpss", "sosyal yardım", "sosyal destek", "aile kart", "çözger", "medikal", "refakat", "erken müdahale", "dehb", "disleksi", "nöroloj", "burs başvuru", "65 yaş aylığ",
].join("|"), "u");
/** Herkesi ilgilendiren sosyal haklar ve kanunlar. Yalnız başlığa bakılır; özetler çok geniş. */
const GENEL = new RegExp(`(?<!\\p{L})(?:${[
  "asgari ücret", "emekli", "sgk(?!\\p{L})", "ssk(?!\\p{L})", "bağ-?kur", "gss(?!\\p{L})", "genel sağlık sigorta", "kıdem tazminat", "ihbar tazminat", "işsizlik (?:maaş|ödene|sigorta)", "kısa çalışma",
  "fazla mesai", "yıllık izin", "iş kanun", "işçi hak", "çalışan hak", "doğum (?:yardım|para|izni|borçlan)", "analık", "babalık izni", "süt (?:izni|parası)", "evlilik kredi", "evlenecek", "genç çift", "aile yılı", "çocuk yardım", "kreş",
  "kira (?:art|zam|yardım|destek|sözleşme)", "kiracı", "ev sahib", "tahliye dava", "tüketici", "hakem heyet", "cayma hak", "kyk(?!\\p{L})", "burs(?:u|lar|ları|ların)?(?!\\p{L})", "toki(?!\\p{L})", "sosyal konut", "sosyal hak", "sosyal güvenlik", "yaşlı(?:lık)? (?:aylığ|maaş)",
  "mtv(?!\\p{L})", "vergi (?:iade|indirim|muaf|istisna|af)", "gelir vergi", "yeniden değerleme", "trafik ceza", "ehliyet", "araç muayene", "e-?devlet", "mhrs", "hasta hak", "katılım pay", "geri ödeme list", "aile hekim",
  "fatura destek", "doğal ?gaz (?:destek|yardım)", "elektrik (?:destek|yardım)", "nafaka", "miras(?:çı| (?:pay|hak|hukuk|dava))", "yargı paket", "kanun teklif", "yeni kanun", "yasa teklif", "yeni yasa", "resmi gazete", "dolandırıcı", "kredi kart", "borç yapılandır", "prim (?:borc|gün|af)", "eyt(?!\\p{L})", "ücretsiz ulaşım",
].join("|")})`, "u");
const GENEL_GURULTU = /vietnam|(?<!\p{L})vnd(?!\p{L})|personel al[ıi]m|işçi al[ıi]m|memur al[ıi]m|ihale|kimdir|cinayet|öldür|hayatını kaybet|vefat|yangın|gözalt|tutukla|kaza (?:yap|geçir)|emekli (?:öğretmen|polis|asker|albay|general|imam|müdür|başkan)|ziyaret|kermes|ödül|yarışma/u;
export const genelHak = (h: { title: string; source_name?: string }) => { const t = sade(h.title); return GENEL.test(t) && !GENEL_GURULTU.test(`${t} ${sade(h.source_name ?? "")}`); };
export const ilgili = (h: { title: string; summary: string; source_name?: string }) => ILGILI.test(sade(`${h.title} ${h.summary}`)) || genelHak(h);

const ULUSAL = ["anadolu ajansı", "aa", "trt haber", "hürriyet", "milliyet", "sabah", "sözcü", "habertürk", "cnn türk", "ntv", "dha", "demirören haber ajansı", "iha", "ihlas haber ajansı",
  "türkiye gazetesi", "yeni şafak", "karar", "cumhuriyet", "birgün", "t24", "haber 7", "haber7", "a haber", "ekonomim", "dünya gazetesi", "euronews", "bbc", "gazete duvar", "bianet", "evrensel"];
const ZAYIF = /vietnam|howl\.link|\.vn\b|forum|blog/i;
const RESMI_AD = /(belediyesi|belediye başkanlığı|bakanlığı|valiliği|kaymakamlığı|genel müdürlüğü|il müdürlüğü|resm[iî] gazete|sosyal güvenlik kurumu|^sgk$|^işkur$|^ösym$|^meb$)\s*$/u;
export function sinif(ad: string, url: string): Sinif {
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* boş */ }
  if (/\.(gov|bel|edu|pol)\.tr$/.test(host)) return "resmi";
  const a = kucuk(ad).trim();
  if (ZAYIF.test(a) || ZAYIF.test(host)) return "zayif";
  if (RESMI_AD.test(a)) return "resmi";
  if (a.split("|").some((p) => ULUSAL.includes(p.trim())) || /^(aa|trthaber|hurriyet|milliyet|sabah|sozcu|haberturk|cnnturk|ntv|dha|iha|yenisafak|karar|cumhuriyet|birgun|t24|haber7|ahaber|ekonomim|bianet)\.(com|org|com\.tr)$/.test(host)) return "ulusal";
  return "yerel";
}

/** Google Haberler başlığının sonundaki "- Kaynak" kısmını atar. */
export function baslik(t: string, ad: string) {
  let s = String(t ?? "").replace(/\s+/g, " ").trim();
  const i = s.lastIndexOf(" - ");
  if (i > 15 && (kucuk(s.slice(i + 3)) === kucuk(ad) || s.length - i < 45)) s = s.slice(0, i);
  return s.replace(/^haberler \| /i, "").trim();
}
const DUR = new Set("ve ile için bir bu şu da de ki mi mı ne en çok daha yeni son dakika oldu olan olarak gibi kadar sonra önce kendi tüm her türkiye türk haber haberi haberleri başladı belli gün yıl bile büyük nasıl zaman açıklandı geldi edildi yapıldı düzenlendi".split(" "));
export function kokler(s: string) {
  const out = new Set<string>();
  for (const w of sade(s).replace(/['’][\p{L}]+/gu, "").match(/[\p{L}\d]+/gu) ?? []) {
    if (w.length < 3 || DUR.has(w)) continue;
    out.add(/^\d+$/.test(w) ? w : w.slice(0, 5));
  }
  return out;
}

const ILLER = new Set("adana adıyaman afyon ağrı aksaray amasya ankara antalya ardahan artvin aydın balıkesir bartın batman bayburt bilecik bingöl bitlis bolu burdur bursa çanakkale çankırı çorum denizli diyarbakır düzce edirne elazığ erzincan erzurum eskişehir gaziantep giresun gümüşhane hakkari hatay ığdır isparta istanbul izmir kahramanmaraş karabük karaman kars kastamonu kayseri kilis kırıkkale kırklareli kırşehir kocaeli konya kütahya malatya manisa mardin mersin muğla muş nevşehir niğde ordu osmaniye rize sakarya samsun şanlıurfa siirt sinop sivas şırnak tekirdağ tokat trabzon tunceli uşak van yalova yozgat zonguldak".split(" ").map((x) => x.slice(0, 5)));
const ilSet = (s: Set<string>) => [...s].filter((w) => ILLER.has(w));
/** İkisi de il adı veriyor ve hiçbiri ortak değilse ayrı olaydır. */
const farkliIl = (a: Set<string>, b: Set<string>) => {
  const x = ilSet(a), y = ilSet(b);
  return x.length > 0 && y.length > 0 && !x.some((w) => y.includes(w));
};

/** Aynı haberi tek konuda toplar. Nadir sözcükler daha ağır sayılır. */
export function grupla(items: Ham[], mevcut: Konu[] = []): Konu[] {
  const df = new Map<string, number>();
  const hepsi = [...items.map((i) => kokler(baslik(i.title, i.source_name))), ...mevcut.map((m) => m.stems)];
  for (const s of hepsi) for (const w of s) df.set(w, (df.get(w) ?? 0) + 1);
  const N = hepsi.length || 1;
  const ag = (w: string) => Math.log(1 + N / (df.get(w) ?? 1));
  const top = (s: Iterable<string>) => { let t = 0; for (const w of s) t += ag(w); return t; };
  const groups: (Konu & { uye: Set<string>[] })[] = mevcut.map((m) => ({ ...m, uye: [m.stems] }));
  const sirali = items.map((it, i) => ({ it, s: hepsi[i] })).sort((a, b) => b.s.size - a.s.size);
  for (const { it, s } of sirali) {
    const t = baslik(it.title, it.source_name);
    let best: typeof groups[number] | null = null, bs = 0;
    for (const g of groups) {
      for (const u of g.uye) {
        const ortak = [...s].filter((w) => u.has(w));
        if (ortak.length < 2 || (farkliIl(s, u) && ortak.length < 5)) continue;
        const o = top(ortak);
        const kap = o / Math.min(top(s), top(u));          // kapsama
        const jac = o / (top(s) + top(u) - o);             // benzerlik
        const p = ortak.length >= 3 ? Math.max(jac * 1.6, kap * 0.95) : jac * 1.3;
        if (p > bs) { bs = p; best = g; }
      }
    }
    const k: Kaynak = { ad: it.source_name.trim(), url: it.url, sinif: sinif(it.source_name, it.url), tarih: it.published_at };
    if (best && bs >= 0.62) {
      best.refs.push(it.ref);
      if (!best.sources.some((x) => kucuk(x.ad) === kucuk(k.ad))) best.sources.push(k);
      if (best.uye.length < 8) best.uye.push(s);
      if (it.published_at && (!best.published_at || it.published_at < best.published_at)) best.published_at = it.published_at;
    } else {
      groups.push({ title: t.length > 170 ? t.slice(0, 168) + "…" : t, summary: temizOzet(it, t), sources: [k], published_at: it.published_at, refs: [it.ref], stems: s, uye: [s] });
    }
  }
  return groups;
}
function temizOzet(it: Ham, t: string) {
  const s = String(it.summary ?? "").replace(/\s+/g, " ").trim();
  return kokler(s).size > kokler(`${t} ${it.source_name}`).size + 3 ? s.slice(0, 400) : "";
}

const SIRA: Record<Sinif, number> = { resmi: 0, ulusal: 1, yerel: 2, zayif: 3 };
export const diz = (s: Kaynak[]) => [...s].sort((a, b) => SIRA[a.sinif] - SIRA[b.sinif]);
export function dogrulama(s: Kaynak[]): "resmi" | "basin" | "dogrulanmadi" {
  if (s.some((k) => k.sinif === "resmi")) return "resmi";
  if (s.some((k) => k.sinif === "ulusal") || s.filter((k) => k.sinif === "yerel").length >= 3) return "basin";
  return "dogrulanmadi";
}
export function guncellik(pub: string | null, now = Date.now()): [number, string] {
  if (!pub) return [4, "Yayın tarihi bilinmiyor"];
  const h = (now - Date.parse(pub)) / 3600_000;
  if (h <= 24) return [20, "Son 24 saatte yayımlandı"];
  if (h <= 48) return [16, "Son 2 günde yayımlandı"];
  if (h <= 72) return [12, "Son 3 günde yayımlandı"];
  if (h <= 168) return [7, "Son 7 günde yayımlandı"];
  return [0, "7 günden eski"];
}
export function kaynakPuani(s: Kaynak[]): [number, string] {
  const n = (x: Sinif) => s.filter((k) => k.sinif === x).length;
  if (n("resmi")) return [20, "Resmî kurum kaynağı var"];
  if (n("ulusal") >= 2) return [17, `${n("ulusal")} ulusal yayında geçiyor`];
  if (n("ulusal")) return [14, `Ulusal basın: ${s.find((k) => k.sinif === "ulusal")!.ad}`];
  if (n("yerel") >= 3) return [11, `${n("yerel")} yerel kaynakta geçiyor`];
  if (n("yerel")) return [6, "Yalnız yerel kaynak, resmî teyit yok"];
  return [1, "Kaynak güvenilir değil"];
}

