// Ailelerin Gündemi / Bilgi Boşluğu / Dünya Radarı için kural tabanlı sınıflandırma (yapay zekâsız, ücretsiz).

/** Türkçe karakterleri sadeleştirir, küçük harfe çevirir: eşleştirme için. */
export function sade(s: unknown): string {
  return String(s ?? "")
    .replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase()
    .replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export type Kategori = {
  ad: string;
  re: RegExp;
  kitle: string;
  ozellik: string | null; // reels-bot/kaynak.ts UYGULAMA anahtarı: yalnız uygulamada gerçekten olan özellik
  pratik: boolean;        // haklar/başvuru gibi kaydedilip paylaşılan pratik bilgi mi
};

// Sözcükler sade() çıktısıyla eşleşir (Türkçe karaktersiz, küçük harf).
export const KATEGORI: Record<string, Kategori> = {
  cp: { ad: "Serebral palsi", re: /\b(serebral|cerebral pals|spastik|cp li|cp\b|periventrik|pvl\b)/, kitle: "SP'li çocuğu olan aileler, fizyoterapistler", ozellik: "tani", pratik: false },
  otizm: { ad: "Otizm", re: /\b(otizm|otistik|autis|oss\b|otizm spektrum)/, kitle: "Otizmli çocuğu olan aileler, özel eğitim öğretmenleri", ozellik: "tani", pratik: false },
  down: { ad: "Down sendromu", re: /\b(down sendrom|down syndrome|trizomi 21|trisomy 21)/, kitle: "Down sendromlu çocuğu olan aileler", ozellik: "tani", pratik: false },
  epilepsi: { ad: "Epilepsi", re: /\b(epilep|nobet gecir|nobetler|sara hastal|seizure|west sendrom)/, kitle: "Epilepsili çocuğu olan aileler", ozellik: "ilac", pratik: false },
  nadir: { ad: "Nadir hastalıklar", re: /\b(nadir hastal|rare disease|sma\b|spinal muskuler|spinal muscular|duchenne|dmd\b|zolgensma|spinraza)/, kitle: "Nadir hastalığı olan çocukların aileleri", ozellik: "bilim", pratik: false },
  genetik: { ad: "Genetik hastalıklar", re: /\b(genetik|gen tedavi|gene therap|kromozom|mutasyon|mutation|adnp|kmt2e)/, kitle: "Genetik tanı almış çocukların aileleri", ozellik: "bilim", pratik: false },
  haklar: { ad: "Engelli hakları", re: /\b(engelli hak|haklari|hakki var|kanun|yonetmelik|mevzuat|ayrimcilik|disability right|engelli kimlik|indirim hakki)/, kitle: "Engelli raporu olan bireyler ve aileleri", ozellik: "hak", pratik: true },
  yardim: { ad: "Sosyal yardımlar", re: /\b(sosyal yardim|engelli ayligi|engelli maasi|yakini ayligi|nakdi|sydv|yardim parasi|aile destek|aile kart|benefit)/, kitle: "Düşük gelirli engelli bireyler ve aileleri", ozellik: "hak", pratik: true },
  otv: { ad: "ÖTV / MTV muafiyeti", re: /\b(otv muaf|otv istisna|mtv muaf|arac muafiyet|engelli arac vergi|engelli.{0,40}\botv\b|\botv\b.{0,40}engelli)/, kitle: "Araç almak isteyen engelli bireyler ve aileleri", ozellik: "hak", pratik: true },
  evdebakim: { ad: "Evde bakım yardımı", re: /\b(evde bakim|bakim maasi|bakim ucreti|bakim parasi)/, kitle: "Tam bağımlı bireye bakan aileler", ozellik: "hak", pratik: true },
  cozger: { ad: "ÇÖZGER / rapor", re: /\b(cozger|saglik kurulu|engel orani|engelli raporu|ozel gereksinim raporu|rapor yenile|agir engelli)/, kitle: "Rapor alacak ya da yenileyecek aileler", ozellik: "hak", pratik: true },
  ram: { ad: "RAM", re: /\b(ram\b|rehberlik ve arastirma|egitsel degerlendirme)/, kitle: "Okul çağındaki özel gereksinimli çocukların aileleri", ozellik: "hak", pratik: true },
  bep: { ad: "BEP", re: /\b(bep\b|bireysellestirilmis egitim)/, kitle: "Kaynaştırma öğrencisi aileleri, öğretmenler", ozellik: null, pratik: true },
  ozelegitim: { ad: "Özel eğitim", re: /\b(ozel egitim|kaynastirma|butunlestirme|rehabilitasyon merkez|special education|inclusive education|evde egitim)/, kitle: "Aileler, özel eğitim öğretmenleri", ozellik: "uzman", pratik: true },
  fizyo: { ad: "Fizyoterapi", re: /\b(fizyoterap|fizik tedavi|physiotherap|physical therap|yurume egitim)/, kitle: "Aileler, fizyoterapistler", ozellik: "uzman", pratik: false },
  ergo: { ad: "Ergoterapi", re: /\b(ergoterap|occupational therap|duyu butunleme|duyusal|sensory)/, kitle: "Aileler, ergoterapistler", ozellik: "uzman", pratik: false },
  dil: { ad: "Dil ve konuşma terapisi", re: /\b(dil ve konusma|konusma terap|speech therap|konusmuyor|gec konusma|kekeme|dil gelisim)/, kitle: "Konuşması geciken çocukların aileleri", ozellik: "uzman", pratik: false },
  aac: { ad: "Alternatif iletişim", re: /\b(alternatif iletisim|aac\b|iletisim kart|augmentative|goz takip|eye track|pecs\b)/, kitle: "Konuşamayan bireylerin aileleri, terapistler", ozellik: null, pratik: false },
  medikal: { ad: "Medikal cihazlar", re: /\b(medikal|tekerlekli sandalye|wheelchair|yurutec|protez|prosthe|ortez|orthos|sut fiyat|akulu sandalye)/, kitle: "Cihaz kullanan bireyler ve aileleri", ozellik: "destek", pratik: true },
  arac: { ad: "Engelli araçları", re: /\b(engelli arac|engelli otomobil|arac donusum|adapted vehicle|engelli otopark|park karti)/, kitle: "Araç kullanan engelli bireyler ve aileleri", ozellik: "hak", pratik: true },
  erisim: { ad: "Erişilebilirlik", re: /\b(erisilebilir|accessib|rampa|asansor|engelsiz sehir|kaldirim)/, kitle: "Tekerlekli sandalye kullananlar ve aileleri", ozellik: "harita", pratik: false },
  istihdam: { ad: "Engelli istihdamı", re: /\b(istihdam|ekpss|engelli kadro|engelli memur|engelli isci|is ilani|employment|iskur)/, kitle: "İş arayan engelli bireyler", ozellik: "kariyer", pratik: true },
  bakici: { ad: "Bakıcı ve gölge öğretmen", re: /\b(bakici|golge ogretmen|bakim veren|caregiver|shadow teacher)/, kitle: "Bakıcı ya da gölge öğretmen arayan aileler", ozellik: "ilan", pratik: true },
  psiko: { ad: "Ailelerin psikolojik/sosyal ihtiyaçları", re: /\b(psikolog|depresyon|tukenmis|kaygi|anksiyete|ebeveyn|yalniz hiss|caregiver burnout|mental health)/, kitle: "Özel gereksinimli çocuğu olan anne-babalar", ozellik: "forum", pratik: false },
  beslenme: { ad: "Beslenme", re: /\b(beslenme|diyet|vitamin|yutma|nutrition|feeding|gastrostomi|peg\b|kilo alam)/, kitle: "Beslenme sorunu yaşayan çocukların aileleri", ozellik: "barkod", pratik: false },
  bilim: { ad: "Bilimsel gelişmeler", re: /\b(arastirma|klinik calisma|kok hucre|stem cell|eksozom|exosome|tedavi umudu|bilim insan|clinical trial|randomi)/, kitle: "Yeni tedavileri takip eden aileler", ozellik: "bilim", pratik: false },
};

export function kategoriler(metin: unknown): string[] {
  const s = sade(metin);
  if (!s) return [];
  return Object.entries(KATEGORI).filter(([, k]) => k.re.test(s)).map(([id]) => id);
}

// ---------------------------------------------------------------- Dünya Radarı

export const ULKE: Record<string, RegExp> = {
  "ABD": /\b(abd|usa|united states|amerika|american|fda|nih|california|texas|new york|boston|harvard|stanford|mit)\b/,
  "Kanada": /\b(canada|kanada|canadian|toronto|ontario)\b/,
  "İngiltere": /\b(uk|united kingdom|ingiltere|britain|british|england|nhs|london|scotland|oxford|cambridge)\b/,
  "Almanya": /\b(germany|almanya|german|berlin|munich)\b/,
  "Japonya": /\b(japan|japonya|japanese|tokyo|osaka)\b/,
  "Güney Kore": /\b(korea|kore|korean|seoul)\b/,
  "Avustralya": /\b(australia|avustralya|australian|sydney|melbourne)\b/,
  "İsveç": /\b(sweden|isvec|swedish|stockholm|karolinska)\b/,
  "Hollanda": /\b(netherlands|hollanda|dutch|amsterdam)\b/,
  "Fransa": /\b(france|fransa|french|paris)\b/,
  "İsviçre": /\b(switzerland|isvicre|swiss|zurich|geneva|cenevre)\b/,
  "İtalya": /\b(italy|italya|italian|rome|milan)\b/,
  "İspanya": /\b(spain|ispanya|spanish|madrid|barcelona)\b/,
};

export function ulkeBul(...metinler: unknown[]): string | null {
  const s = sade(metinler.join(" "));
  for (const [ad, re] of Object.entries(ULKE)) if (re.test(s)) return ad;
  return null;
}

export const ALAN: Record<string, { ad: string; re: RegExp }> = {
  rehab: { ad: "🦿 Rehabilitasyon ve robotik", re: /\b(rehabilit|robot|exoskeleton|dis iskelet|ekzoskelet|yurume)/ },
  yz: { ad: "🤖 Yapay zekâ ve akıllı cihazlar", re: /\b(yapay zeka|artificial intelligence|ai\b|akilli|smart|sensor|wearable|giyilebilir)/ },
  iletisim: { ad: "💬 İletişim, göz takibi, BCI", re: /\b(aac\b|alternatif iletisim|augmentative|goz takip|eye track|beyin bilgisayar|brain computer|bci\b|neuralink|implant)/ },
  sandalye: { ad: "♿ Tekerlekli sandalye ve hareket", re: /\b(tekerlekli sandalye|wheelchair|mobility|hareket kabiliyet|scooter)/ },
  egitim: { ad: "🎓 Eğitim yöntemleri", re: /\b(egitim|education|school|okul|teacher|ogretmen|learning|ogrenme)/ },
  sehir: { ad: "🏙 Erişilebilir şehir ve uygulamalar", re: /\b(erisilebilir|accessib|app\b|uygulama|transit|ulasim|transport)/ },
  sosyal: { ad: "🤝 Sosyal destek", re: /\b(sosyal|social|benefit|yardim|destek|support|funding|hibe|grant)/ },
  cihaz: { ad: "🩺 Medikal cihaz ve tedavi", re: /\b(device|cihaz|protez|prosthe|ilac|drug|therapy|tedavi|gene|gen\b|stem cell)/ },
  bilim: { ad: "🔬 Bilimsel araştırma", re: /\b(study|arastirma|trial|calisma|university|universite|researchers|arastirmaci)/ },
};

export function alanlar(...metinler: unknown[]): string[] {
  const s = sade(metinler.join(" "));
  return Object.entries(ALAN).filter(([, a]) => a.re.test(s)).map(([id]) => id);
}
