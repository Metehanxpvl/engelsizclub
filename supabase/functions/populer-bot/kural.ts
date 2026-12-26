// Popüler Konular — kategori, gürültü ve benzerlik kuralları (yapay zekâsız).
import type { Any } from "./ortak.ts";

/** Doğru Türkçe küçük harf: İ → i, I → ı. */
export const kucuk = (s: unknown) => String(s ?? "").replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase().normalize("NFC").replace(/\s+/g, " ").trim();
/** Türkçe harfleri de tanıyan kelime sınırı (JS'in \b'si ö, ı, ş gibi harflerde yanlış çalışır). */
const kelime = (l: string) => `(?<![\\p{L}\\p{N}])(?:${l})(?![\\p{L}\\p{N}])`;
/** Kök: sonuna ek alabilir (emekli → emeklilere). */
const kok = (l: string) => `(?<![\\p{L}\\p{N}])(?:${l})`;
const re = (kisaltma: string, kokler: string) => new RegExp(`${kelime(kisaltma)}|${kok(kokler)}`, "u");

export type Kat = "SGK_Calisma" | "Saglik_GSS" | "Sosyal_Yardim_Egitim" | "Tuketici_Vergi_Finans" | "Engelli_Erisim" | "Herkese_Faydali";
export const KATEGORI: Record<Kat, { ad: string; re: RegExp }> = {
  Engelli_Erisim: { ad: "♿ Engelli hakları ve erişim", re: re("ötv|ekpss", "engelli|engellilik|erişilebilir|özel tüketim vergi|ortopedik|korumalı iş ?yeri|bakım merkez|özel gereksinim|tekerlekli sandalye|otizm|down sendrom|serebral palsi") },
  SGK_Calisma: { ad: "💼 SGK ve çalışma", re: re("sgk|ssk|5510|4857|5521", "bağ-?kur|emekli|kıdem|ihbar tazminat|asgari ücret|işsizlik (?:maaş|ödene|sigorta)|borçlanma|ihya|kısa çalışma|sosyal sigorta|sosyal güvenlik|çalışma ve sosyal|iş kanun|doğum izni|analık|yıllık izin|malul|maluliyet") },
  Saglik_GSS: { ad: "🩺 Sağlık ve GSS", re: re("sut|gss|mhrs|4736", "sağlık uygulama teblig|sağlık uygulama tebliğ|genel sağlık sigorta|sağlık bakanlı|sağlık hizmet|ilaç|ilac|tıbbi cihaz|tıbbî cihaz|geri ödeme|katılım pay|aile hekim|e-?nabız|reçete|çözger|sağlık kurulu|hastane|hasta hak") },
  Sosyal_Yardim_Egitim: { ad: "🤝 Sosyal yardım ve eğitim", re: re("kyk|toki|2022 sayılı", "aile ve sosyal hizmet|sosyal hizmet|sosyal yardım|sosyal destek|evde bakım|yaşlı(?:lık)? ayl|muhtaç|doğum yardım|kreş|burs|özel eğitim|rehabilitasyon|kira yardım|aile kart") },
  Tuketici_Vergi_Finans: { ad: "🧾 Tüketici, vergi ve kira", re: re("6502|mtv|bddk|tcmb|kvkk", "tüketici|ticaret bakanlı|ayıplı (?:mal|hizmet)|cayma hak|kira|tahliye|yeniden değerleme|vergi usul|harç|motorlu taşıtlar vergi|gelir vergi|kredi kart|kişisel veri") },
  Herkese_Faydali: { ad: "🇹🇷 Herkese faydalı bilgi", re: re("dask|hgs|mernis", "e-?devlet|fatura|doğal ?gaz|elektrik (?:destek|tarife|abone)|ehliyet|sürücü belge|trafik (?:ceza|sigorta)|araç muayene|kimlik kart|pasaport|bedelli asker|toplu taşıma|ücretsiz ulaşım|konut kredi|sosyal konut|kentsel dönüşüm|dolandırıcı|miras|nafaka|emlak vergi|okul kayıt|öğrenci affı|faizsiz kredi|evlilik kredi|genç(?:lere|ler için) destek") },
};
export const KATLAR = Object.keys(KATEGORI) as Kat[];
export const kategoriBul = (s: unknown): Kat | null => { const k = kucuk(s); return KATLAR.find((x) => KATEGORI[x].re.test(k)) ?? null; };

const RG_GURULTU = new RegExp(kok("ithalatta haksız rekabet|damping|ithalatta (?:gözetim|korunma)|gözetim uygulanması|acele kamulaştır|kamulaştırma|(?:kesin korunacak hassas alan|doğal sit)|orman sınır|mera(?![\\p{L}])|atama kararı|atanma|yapılan atamalar|üyeliklerine"), "u");
const UNIVERSITE = /üniversite|yükseköğretim|yüksekokul/u;
const UNI_GURULTU = /lisansüstü|ön ?lisans|enstitü|uygulama ve araştırma merkez|yönetmeli/u;
const ILAN = new RegExp(kok("yargı ilan|artırma, eksiltme|ihale ilan|çeşitli ilan|icra|tebligat|döviz kurları"), "u");
/** Resmî Gazete başlığı ilk elemesi: kategori ya da null. */
export function rgEle(baslik: string, bolum = ""): Kat | null {
  const b = kucuk(baslik).replace(/[âî]/g, (c) => (c === "â" ? "a" : "i"));
  if (/il[aâ]n b[oö]l/u.test(kucuk(bolum)) || ILAN.test(b) || RG_GURULTU.test(b)) return null;
  if (UNIVERSITE.test(b) && UNI_GURULTU.test(b) && !/engelli|burs/u.test(b)) return null;
  return kategoriBul(b);
}

const DUR = new Set("için olan daha neler nasıl zaman kadar olacak oldu mı mi mu ne ve ile bir bu da de son dakika haber haberi haberleri yeni açıklandı belli kim kimler var yok 2025 2026 2027 aralık ocak yılı yıl tarihi".split(" "));
/** Karşılaştırma kökleri: anlamlı kelimelerin ilk 5 harfi. */
export const kokler = (s: unknown) => new Set(kucuk(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !DUR.has(w)).map((w) => w.slice(0, 5)));
export function benzerlik(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let o = 0;
  for (const x of a) if (b.has(x)) o++;
  return o < 2 ? 0 : o / Math.min(a.size, b.size);
}

/** Metindeki rakamlar; binlik nokta kaldırılır. */
export const sayilar = (s: unknown) => (String(s ?? "").match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/\.(?=\d{3}(?:\D|$))/g, ""));
export const KONTROL = "[kontrol edilecek]";
/** Kaynakta geçmeyen rakamları "[kontrol edilecek]" yapar; değiştirilenleri döndürür. */
export function rakamDenetle(metin: unknown, kanit: Set<string>): { metin: string; sorunlu: string[] } {
  const sorunlu: string[] = [];
  const m = String(metin ?? "").replace(/%?\s?\d+(?:[.,]\d+)*(?:\s?(?:bin|milyon)(?![\p{L}]))?(?:\s?(?:TL|₺|lira))?/gu, (x) => {
    const n = sayilar(x)[0];
    // "237 bin" ile "237.000" aynı tutardır.
    const kat = /milyon/.test(x) ? 1e6 : /bin/.test(x) ? 1000 : 1;
    if (kat > 1 && kanit.has(String(Math.round(Number(n.replace(",", ".")) * kat)))) return x;
    if (!n || kanit.has(n) || kanit.has(n.replace(/^0+(?=\d)/, ""))) return x;
    sorunlu.push(n);
    return (/^\s/.test(x) ? " " : "") + KONTROL;
  });
  return { metin: m, sorunlu };
}
export const kanitSayilari = (s: string) => new Set([
  ...sayilar(s).flatMap((n) => [n, n.replace(/^0+(?=\d)/, "")]),
  ...[...s.matchAll(/(\d+(?:,\d+)?)\s?(bin|milyon)(?![\p{L}])/giu)].map((m) => String(Math.round(Number(m[1].replace(",", ".")) * (m[2].toLowerCase() === "bin" ? 1000 : 1e6)))),
]);

const SORU = /ne kadar olacak|olacak mı|gelecek mi|tahmin|senaryo|beklenen|bekleniyor|ne zaman|kaç tl|ne kadar\?|hesaplama|formül|teklif|masada|iddia/u;
const KESIN = /netleş|belli oldu|belirlendi|açıklandı|resmiyet|kesinleşti|yükseldi|arttı|zamlandı|oldu(?![\p{L}])/u;
/** Haberlerin çoğu tahmin ya da soru başlığıysa konu henüz kesinleşmemiştir. */
export const tahminMi = (basliklar: string[]) => basliklar.length > 0 && basliklar.filter((b) => SORU.test(kucuk(b))).length / basliklar.length >= 0.4;
export const kesinDiyor = (s: string) => KESIN.test(kucuk(s));

const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]+/gu;
export const emojisiz = (s: unknown) => String(s ?? "").replace(EMOJI, "").replace(/\*\*|__/g, "").replace(/[ \t]+/g, " ").trim();
/** Açıklamada emoji yalnız en sonda ve en fazla iki tane. */
export function sonEmoji(s: unknown): string {
  const bulunan = [...new Set([...String(s ?? "").matchAll(/\p{Extended_Pictographic}\u{FE0F}?/gu)].map((m) => m[0]))].slice(0, 2);
  const govde = String(s ?? "").replace(/#[\p{L}\p{N}_]+/gu, "").split("\n").map(emojisiz).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return bulunan.length ? `${govde} ${bulunan.join("")}` : govde;
}
/** 5-8 adet, her kelimesi büyük harfle başlayan etiket (ekran okuyucular doğru okusun). */
export function etiketler(l: Any): string[] {
  const duz = (s: string) => s.replace(/^#/, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map((w) => /^(sgk|ssk|gss|ötv|mtv|kyk|sut|mhrs|ekpss|toki)$/.test(kucuk(w)) ? w.toLocaleUpperCase("tr") : w[0].toLocaleUpperCase("tr") + w.slice(1)).join("");
  const out = [...new Set((Array.isArray(l) ? l : []).map((x) => duz(String(x))).filter((x) => x.length > 2 && x.length < 40))];
  for (const y of ["EngelsizClub", "SosyalHaklar", "HakkınıBil", "SGK", "SosyalGüvenlik"]) if (out.length < 5 && !out.includes(y)) out.push(y);
  return out.slice(0, 8).map((x) => "#" + x);
}
