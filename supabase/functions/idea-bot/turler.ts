// Karusel türleri, kaynak türüne uygun türler ve uygulama özellikleri. Yapay zekâsız sabit tanımlar;
// idea-bot ve radar-bot aynı dosyayı kullanır.

// ---------------------------------------------------------------- Karusel türleri

export const TURLER: Record<string, { ad: string; yapi: string; max: number; iki?: [string, string] }> = {
  bilim_ozet: { ad: "🔬 Araştırma özeti", max: 8, yapi: `Bilimsel araştırma özeti. Maddeler bu soruların cevabıdır, başlığı soru olsun; makalede cevabı olmayan soruyu ATLA: Araştırma neden yapıldı? · Bilim insanları neyi araştırdı? · Araştırma nasıl yapıldı? · Kimler üzerinde yapıldı? · Ne bulundu? · Bulgular ne anlama geliyor? · Sınırlılıkları neler? · Aileler için neden önemli?` },
  bilim_yontem: { ad: "🧪 Yöntemi anlatan", max: 7, yapi: `Araştırmanın YÖNTEMİNİ anlatan içerik (özet değil): çalışma türü ne demek, katılımcılar nasıl seçildi, ne ölçüldü, kontrol grubu var mı, kanıt düzeyi neden böyle, sonuç nasıl okunmalı. Okura bilimsel makale okumayı öğreten bir dil.` },
  haber_ozet: { ad: "📰 Haber özeti", max: 6, yapi: `Haber karuseli. Maddeler: Ne oldu? · Neden önemli? · Kimleri ilgilendiriyor? · Neler değişti? · Ne yapmalı? Kaynakta cevabı olmayanı ATLA.` },
  rehber: { ad: "📘 Detaylı bilgi rehberi", max: 7, yapi: `Konuyu baştan sona anlatan rehber: kısa açıklama, önemli bilgiler, ayrıntılar, kimleri ilgilendirdiği, dikkat edilmesi gerekenler, özet.` },
  basvuru: { ad: "📝 Adım adım başvuru", max: 7, yapi: `Başvuru rehberi: kimler başvurabilir, şartlar, gerekli belgeler, başvuru yeri ve kanalı, adım adım süreç, dikkat edilecekler. Resmî bağlantı varsa son maddede ver.` },
  haklar: { ad: "⚖️ Haklarımızı öğrenelim", max: 7, yapi: `Hak anlatımı: hakkın ne olduğu, kimlerin yararlanabileceği, şartlar, nereden ve nasıl alınacağı, sık yapılan hatalar.` },
  karsilastirma: { ad: "🔁 Eski / yeni karşılaştırma", max: 6, iki: ["ÖNCE", "ŞİMDİ"], yapi: `Eski ve yeni düzenleme karşılaştırması. Her madde bir başlıktır; "text" eski durumu, "text2" yeni durumu anlatır. Kaynak eski durumu açıkça yazmıyorsa o maddeyi yazma.` },
  soru_cevap: { ad: "❓ En çok sorulan 5 soru", max: 6, yapi: `Soru-cevap: her madde "title" alanında ailelerin gerçekten soracağı bir soru, "text" alanında kısa ve kaynaklı cevap.` },
  dogru_yanlis: { ad: "🚫 Doğru bilinen yanlışlar", max: 6, iki: ["YANLIŞ", "DOĞRU"], yapi: `Doğru bilinen yanlışlar: her maddede "text" yaygın yanlış inanış, "text2" kaynağa dayalı doğru bilgi. Kaynak doğrusunu açıkça söylemiyorsa o maddeyi yazma.` },
  aile: { ad: "👨‍👩‍👧 Ailelerin bilmesi gerekenler", max: 7, yapi: `Ailelerin bilmesi gerekenler listesi: günlük hayata dönük, uygulanabilir, kısa maddeler.` },
  firsat: { ad: "🏛 Belediye ve şehir fırsatı", max: 6, yapi: `Fırsat duyurusu: ŞEHİR ve İLÇE ilk maddede açıkça yazsın; ne sunuluyor, kimler yararlanabilir, son tarih, nasıl başvurulur.` },
  teknoloji: { ad: "🦾 Teknoloji tanıtımı", max: 6, yapi: `Yardımcı teknoloji tanıtımı: ne işe yarar, kimlere uygun, nasıl çalışır, bilinen sınırlılıklar. Üretici iddiası ile bağımsız değerlendirmeyi ayır; ürünü reklam diliyle övme.` },
  istatistik: { ad: "📊 İstatistik", max: 6, yapi: `İstatistik karuseli: her madde tek bir veri. Her maddede verinin YILI, kapsamı ve tanımı yazsın. Veri yalnız kaynaktan alınır; oran hesaplama, yuvarlama, tahmin yapma.` },
  basari: { ad: "🌟 Başarı hikâyesi", max: 6, yapi: `Başarı hikâyesi: kim, ne başardı, hangi zorluğu aştı, ailelere ne ilham verir. Yalnız kaynakta yazanlar; kişi hakkında uydurma ayrıntı ya da alıntı yok.` },
  etkinlik: { ad: "🎈 Etkinlik tanıtımı", max: 5, yapi: `Etkinlik tanıtımı: ne, nerede (şehir/ilçe), ne zaman, kimler katılabilir, ücret ve kayıt bilgisi.` },
  quiz: { ad: "🧩 Mini bilgi yarışması", max: 6, yapi: `Mini yarışma: her madde "title" alanında bir soru ve "text" alanında cevabı ile kısa açıklaması. Cevaplar kaynaktan.` },
  erisim: { ad: "♿ Erişilebilir yaşam rehberi", max: 6, yapi: `Erişilebilir yaşam rehberi: pratik, günlük hayatta uygulanabilir öneriler.` },
  uygulama: { ad: "📱 Uygulama tanıtımı", max: 6, yapi: `Engelsiz Club uygulamasının bir özelliğini tanıtan karusel: hangi sorunu çözer, nasıl kullanılır (adım adım), kimler için faydalı. Yalnız aşağıda yazan özellikleri anlat; olmayan bir özelliği varmış gibi yazma.` },
};
/** Kaynak türüne uygun karusel türleri (ilki varsayılan). */
export const UYGUN: Record<string, string[]> = {
  bilim: ["bilim_ozet", "bilim_yontem", "soru_cevap", "dogru_yanlis"],
  haber: ["haber_ozet", "rehber", "soru_cevap", "aile", "basari", "teknoloji", "istatistik"],
  mevzuat: ["haber_ozet", "haklar", "karsilastirma", "soru_cevap", "basvuru"],
  destek: ["firsat", "basvuru", "etkinlik", "rehber"],
  uygulama: ["uygulama"],
  serbest: ["rehber", "haklar", "basvuru", "soru_cevap", "dogru_yanlis", "aile", "erisim", "teknoloji", "istatistik", "quiz"],
};

// ---------------------------------------------------------------- Uygulama özellikleri (yalnız uygulamada gerçekten olanlar)

export const UYGULAMA: Record<string, { ad: string; metin: string }> = {
  hak: { ad: "Hak Sorgulama ve Hak Dosyası", metin: "Hak Sorgulama: kullanıcı birkaç soruyu cevaplar, uygulama kendisine uygun hakları listeler. Her hak için Hak Dosyası: şartlar, gerekli belgeler, nereye başvurulacağı adım adım anlatılır." },
  destek: { ad: "Destek Sorgulama", metin: "Destek Sorgulama: tekerlekli sandalye, ortez gibi medikal ürünlerde SGK'nın ödediği tutarları (SUT fiyat tablosu) ve ürünün nasıl alınacağını gösterir." },
  tani: { ad: "Tanıdan Sonra", metin: "Tanıdan Sonra: tanı alan ailelere hangi doktor bölümlerine ve terapilere yönelmeleri gerektiğini ağaç yapısında gösteren yol haritası. Aile eksik dalları işaretleyebilir, gerekmeyene 'ihtiyacım yok' diyebilir. Teşhis koymaz, tıbbi tavsiye değildir." },
  barkod: { ad: "Barkod ve ürün analizi", metin: "Barkod / Ürün Analizi: ürünün barkodu okutulur, katkı yoğunluğu puanı gösterilir. Ürün ve İlaç sekmeleri vardır." },
  ilac: { ad: "İlaç bilgisi", metin: "İlaç sekmesi: ilaç bilgileri ve TİTCK'nin kamuya açık KÜB/KT (kısa ürün bilgisi ve kullanma talimatı) kaynağına erişim." },
  uzman: { ad: "Uzman Bul", metin: "Uzman Bul: fizyoterapist, ergoterapist, özel eğitim öğretmeni, bakıcı gibi uzmanların profilleri; il ve meslek grubuna göre filtrelenir, üyeler uzmanlarla iletişime geçer." },
  ilan: { ad: "İlanlar ve ikinci el", metin: "İlanlar: ikinci el tekerlekli sandalye, yürüteç, medikal ve eğitim malzemesi, el emeği ürünler. İlan vermek de satın almak da ücretsizdir. Destek arayanlar uzman ve bakıcı arama ilanı da verebilir." },
  kariyer: { ad: "Engelsiz Kariyer", metin: "Engelsiz Kariyer: yalnız engelli bireylere özel kamu ve özel sektör iş ilanlarının güncel listesi. Ayrıca kurumların uzman iş ilanları yayınlanır." },
  harita: { ad: "Engelsiz Haritalar", metin: "Engelsiz Haritalar: kullanıcılar gidebildikleri ve gidemedikleri (erişilebilir ya da erişilemez) yerleri bildirir, başkaları da bunu görür." },
  kampanya: { ad: "Kampanyalar", metin: "Kampanyalar: işletmelerin Engelsiz Club kullanıcılarına özel indirim ve kampanyaları." },
  forum: { ad: "Forum ve topluluk", metin: "Forum: aileler ve bireyler soru sorar, deneyim paylaşır, birbirine destek olur." },
  bilim: { ad: "Bilimsel arama motoru", metin: "Bilimsel arama: PubMed ve ClinicalTrials.gov gibi veri tabanlarında arama yapar, sonuçları Türkçe getirir." },
  etkinlik: { ad: "Etkinlikler ve Gezi Rehberi", metin: "Etkinlikler: illerdeki AVM, kültür-sanat, tiyatro ve çocuk etkinlikleri. Gezi Rehberi de uygulamada yer alır." },
};

