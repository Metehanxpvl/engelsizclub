// /seed ile isteğe bağlı yüklenen başlangıç konuları (26.12.2026). Doğrulanmamış tutarlar yazılmadı;
// içerik üretilirken rakamlar yalnız kaynaktan alınır.
import type { Konu } from "./depo.ts";

const RG = "https://www.resmigazete.gov.tr/eskiler/2026/12/";
const s = (n: number, kategori: string, konu_basligi: string, kanca: string, ozet: string, anahtar_kelimeler: string[], ek: Partial<Konu> = {}, rg = "", rgBaslik = ""): Partial<Konu> => ({
  konu_basligi, kategori, kanca, ozet, anahtar_kelimeler, durum: "Önerildi", format: "Carousel", tam_metin: true,
  uyari: rg ? [] : ["Başlangıç listesinden geldi; henüz resmî kaynağı eklenmedi"], kaynak_url: rg ? RG + rg : null,
  kanit: { not: `seed-${n}`, ...(rg ? { basliklar: [{ b: rgBaslik, k: "Resmî Gazete", u: RG + rg }], rg: { url: RG + rg, metin: "", baslik: rgBaslik } } : {}) }, ...ek,
});
export const SEED: Partial<Konu>[] = [
  s(1, "SGK_Calisma", "Borçlanmada yıl sonu son günü: doğum, askerlik, yurt dışı, Bağ-Kur ihya", "Borçlanma için yılın son günlerini kaçırma", "Yıl değişince borçlanma tutarları da değişiyor. Doğum, askerlik, yurt dışı borçlanması ya da Bağ-Kur ihyası düşünenleri ilgilendiriyor.", ["borçlanma", "doğum", "askerlik", "ihya"]),
  s(2, "Saglik_GSS", "Prim borcu olanların devlet hastanesinden yararlanma süresi uzatıldı", "SGK prim borcun var diye hastane kapısından dönme", "Resmî Gazete'de yayımlanan kararla süre 31/12/2027'ye uzatıldı. GSS ve Bağ-Kur prim borcu olanları ilgilendiriyor.", ["GSS", "Bağ-Kur", "prim borcu", "hastane"],
    { uyari: ["Karar metni yalnız süreyi uzatıyor; kapsamı (kimler, hangi hastaneler) SGK'dan doğrula"] }, "20261224-14.pdf", "4736 Sayılı Kanunun 1 inci Maddesinin Birinci Fıkrası Hükmünden Muaf Tutulacakların Tespitine Dair Kararda Değişiklik (Karar Sayısı: 12142)"),
  s(3, "Saglik_GSS", "Yeni yılda GSS primi ve gelir testi", "Gelir testi yaptırmadıysan yeni yılda daha çok ödeyebilirsin", "Asgari ücretle birlikte GSS primi de değişiyor. Sigortası olmayan ve gelir testi yaptırmayanları ilgilendiriyor.", ["GSS primi", "gelir testi"]),
  s(4, "SGK_Calisma", "Yeni yılda işsizlik maaşı nasıl hesaplanacak?", "İşsiz kalırsan yeni yılda ne kadar alırsın?", "İşsizlik maaşının alt ve üst sınırı asgari ücrete bağlı olarak değişiyor. İşten çıkarılan sigortalı çalışanları ilgilendiriyor.", ["işsizlik maaşı", "İŞKUR"]),
  s(5, "Tuketici_Vergi_Finans", "Tüketici Hakem Heyeti sınırı yeni yılda yükseldi", "Paranı geri almak için mahkemeye gitmen gerekmeyebilir", "Hakem heyetine başvuru için parasal sınır yeni yılda artırıldı. Ayıplı mal ya da hizmet alan bütün tüketicileri ilgilendiriyor.", ["hakem heyeti", "tüketici", "ayıplı mal"], { tam_metin: false }, "20261225-8.htm", "6502 Sayılı Kanunun 68 inci ve Tüketici Hakem Heyetleri Yönetmeliğinin 6 ncı Maddelerinde Yer Alan Parasal Sınırların Artırılmasına İlişkin Tebliğ"),
  s(6, "Sosyal_Yardim_Egitim", "Evde bakım ve engelli aylığının yeni yıl tutarları", "Evde bakım ve engelli aylığında yeni tutarlar ne zaman kesinleşiyor?", "Kesin tutarlar enflasyon verisi açıklanınca belli olacak. Evde bakım yardımı ve engelli aylığı alan aileleri ilgilendiriyor.", ["evde bakım", "engelli aylığı"], { uyari: ["Kesin tutarlar açıklanmadan paylaşma"] }),
  s(7, "Engelli_Erisim", "Yeni yılda ÖTV'siz araç limiti", "ÖTV'siz araç alacaksan yeni limiti bekle", "Yeni yıl limiti tebliğle belli olacak. ÖTV muafiyetiyle araç almak isteyen engelli bireyleri ve ailelerini ilgilendiriyor.", ["ÖTV muafiyeti", "araç limiti"], { uyari: ["Tebliğ yayımlanmadan kesin limit yazma"] }),
  s(8, "Sosyal_Yardim_Egitim", "MEB Özel Eğitim Kurumları Yönetmeliği değişikliği", "Özel eğitim merkezlerinde yeni kurallar", "23 Aralık'ta Instagram'da paylaşıldı.", ["özel eğitim", "rehabilitasyon"], { durum: "Yapıldı" }, "20261223-1.htm", "Millî Eğitim Bakanlığı Özel Eğitim Kurumları Yönetmeliğinde Değişiklik Yapılmasına Dair Yönetmelik"),
];
