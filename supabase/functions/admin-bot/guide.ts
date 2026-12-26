// Alt menü ve "Nasıl çalışır?" rehberi.
import { type Any } from "./core.ts";

export const HELP = `👋 <b>Engelsiz Admin</b>

📰 <b>Link → haber:</b> bir haber linki ya da Frontiers for Young Minds makalesi gönder; taslağı hazırlayıp sana göstereyim.
📜 <b>Mevzuat bekçisi:</b> her sabah Resmî Gazete ve Aile Bakanlığı'nda engelli haklarını ilgilendiren bir şey çıkarsa sana yazarım. Bir şey yoksa sessiz kalırım.
💡 <b>Fikir kutusu:</b> aklına gelen fikri yaz ya da ekran görüntüsü at, kaydedeyim; benzeri varsa uyarırım. Linklerde "haber mi, fikir mi?" diye sorarım. Liste için /fikirler
💬 <b>Yorum asistanı:</b> yeni Instagram yorumlarına cevap taslağı getiririm; sen onaylamadan gönderilmez. Otomatik teşekkür için /otoyorum
📈 <b>Trend avcısı:</b> her akşam benzer hesaplarda patlayan gönderileri ve Engelsiz Club için uyarlama fikrini getiririm. Liste için /trend`;

// ---------------------------------------------------------------- Rehber

/** Alttaki kalıcı menü: 12 düğme. Kalan özellikler Raporlar ve Diğer altında. */
export const MENU = {
  keyboard: [
    [{ text: "📡 Popüler Konuları Tara" }],
    [{ text: "🚀 Gündem Radarı" }, { text: "🔥 Viral kontrol" }],
    [{ text: "🎨 Karusel Üret" }, { text: "🎬 Reels Üret" }],
    [{ text: "🧠 Ailelerin Gündemi" }, { text: "🌍 Dünya Radarı" }],
    [{ text: "🎯 Konu fırsatları" }, { text: "💡 Fikir Laboratuvarı" }],
    [{ text: "📅 İçerik Takvimi" }, { text: "📋 Yayın Onay Merkezi" }],
    [{ text: "📊 Raporlar" }, { text: "⚙️ Diğer" }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};
export const MENU_RAPOR = {
  keyboard: [
    [{ text: "📊 Performansım" }, { text: "📈 Haftalık rapor" }],
    [{ text: "🔎 En çok beğenilenler" }, { text: "🕵️ Rakip Analizi" }],
    [{ text: "🧠 İçerik Hafızası" }, { text: "💎 Bilgi Boşluğu" }],
    [{ text: "⬅️ Ana menü" }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};
export const MENU_DIGER = {
  keyboard: [
    [{ text: "📚 Bilimsel Araştırmalar" }, { text: "⚖️ Mevzuat Kontrol" }],
    [{ text: "🧬 Araştırma Takibi" }, { text: "🛡️ Doğruluk Kontrolü" }, { text: "🗓️ Başvuru Takibi" }],
    [{ text: "✍️ İçerik iste" }, { text: "📧 Kampanya daveti" }],
    [{ text: "👥 Takip Listesi" }, { text: "➕ Sayfa ekle" }, { text: "➖ Sayfa sil" }],
    [{ text: "🧮 Yapay zekâ kullanımı" }, { text: "🖌 Tasarım teması" }],
    [{ text: "⚙️ Ayarlar" }, { text: "📖 Nasıl çalışır?" }],
    [{ text: "⬅️ Ana menü" }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};
/** Yeni modüllerin düğmeleri: hangi fonksiyon karşılar. */
export const YENI: Record<string, string> = {
  "📡 Popüler Konuları Tara": "populer-bot",
  "🚀 Gündem Radarı": "radar-bot", "🧮 Yapay zekâ kullanımı": "radar-bot", "🖌 Tasarım teması": "radar-bot", "🎨 Karusel Üret": "radar-bot",
  "📚 Bilimsel Araştırmalar": "radar-bot",
  "🎬 Reels Üret": "reels-bot", "📋 Yayın Onay Merkezi": "reels-bot",
  "🧬 Araştırma Takibi": "takip-bot", "🗓️ Başvuru Takibi": "takip-bot", "🛡️ Doğruluk Kontrolü": "dogruluk-bot",
  "🧠 Ailelerin Gündemi": "gundem-bot", "🌍 Dünya Radarı": "gundem-bot", "💎 Bilgi Boşluğu": "gundem-bot",
  "📅 İçerik Takvimi": "hafiza-bot", "🕵️ Rakip Analizi": "hafiza-bot", "🧠 İçerik Hafızası": "hafiza-bot",
};
/** Eski düğme adları da çalışmaya devam eder (eski klavyesi açık kalan telefonlar için). */
export const ESKI: Record<string, string> = {
  "💡 Fikirlerim": "💡 Fikir Laboratuvarı", "📜 Mevzuat tara": "⚖️ Mevzuat Kontrol", "📋 Takip listesi": "👥 Takip Listesi",
};

/** menu-bot'un karşıladığı düğmeler. */
export const MENU_BOT = new Set([
  "🔎 En çok beğenilenler", "🔥 Viral kontrol", "📊 Performansım", "📈 Haftalık rapor", "🎯 Konu fırsatları",
  "✍️ İçerik iste", "📧 Kampanya daveti", "📋 Takip listesi", "➕ Sayfa ekle", "➖ Sayfa sil",
]);
export const MENU_LABELS = new Set([...MENU.keyboard, ...MENU_RAPOR.keyboard, ...MENU_DIGER.keyboard].flat().map((b) => b.text).concat(Object.keys(ESKI)));

export const GUIDE: Record<string, { title: string; text: string }> = {
  rapor: {
    title: "📊 Raporlar",
    text: `<b>📊 Raporlar</b>

<b>🔎 En çok beğenilenler:</b> takip ettiğin sayfaların son 30 günde en çok beğeni alan gönderileri
<b>📊 Performansım:</b> kendi gönderilerinin son 30 günü
<b>📈 Haftalık rapor:</b> bu hafta ile geçen haftanın karşılaştırması. Her <b>pazar 19:00</b>'da kendiliğinden de gelir.

❤️ beğeni · 💬 yorum · 🔖 kaydetme · 📤 paylaşım · 👁 erişim`,
  },
  icerik: {
    title: "🎯 Konu ve içerik",
    text: `<b>🎯 Konu fırsatları</b>
Başka sayfalarda tutan ama senin paylaşmadığın konuları bulurum. Beğendiğini tek dokunuşla fikir listene eklersin.

<b>✍️ İçerik iste</b>
Düğmeye bas, konuyu yaz. Daha önce paylaştıysan uyarırım, sonra <b>karusel</b> ya da <b>görsel</b> taslağını hazırlarım. Sen onaylamadan paylaşılmaz.`,
  },
  davet: {
    title: "📧 Kampanya daveti",
    text: `<b>📧 Kampanya daveti</b>

1. Düğmeye bas, <b>işletmenin adını</b> yaz (sitesini de eklersen daha sağlam olur).
2. Sitesinde yazan mail adresini bulmaya çalışır, ona özel daveti hazırlarım. Bulamazsam senden isterim.
3. <b>✅ Gönder</b> → mail gider. Basmadan hiçbir şey gitmez.

✏️ Adres yanlışsa kartı <b>doğru mail adresiyle ya da site linkiyle yanıtla</b>. Başka bir yazıyla yanıtlarsan işletmeye özel cümle değişir.
⚠️ Daha önce yazdığın işletmede uyarırım. Günde en fazla 15 davet gider.
✍️ Mailin altına adını eklemek için: <code>/imza Ad Soyad</code>`,
  },
  haber: {
    title: "📰 Haber yap",
    text: `<b>📰 Link → haber</b>

1. Bana bir <b>haber linki</b> gönder.
2. "Bu linkle ne yapayım?" diye sorarım → <b>📰 Haber yap</b>'a bas.
3. Birkaç saniye içinde <b>taslak</b> gelir. Uygulamada henüz görünmez.
4. <b>✅ Yayınla</b> → Güncel Duyurular'a düşer.  <b>❌ Sil</b> → vazgeçersin.

✏️ <b>Düzeltmek:</b> taslak mesajını <b>yanıtla</b>. İlk satır başlık, alt satırlar metin olur.
🖼 <b>Fotoğraf eklemek:</b> taslak mesajını bir <b>fotoğrafla yanıtla</b>.
🌍 <b>Frontiers for Young Minds</b> linki atarsan makalenin tamamını Türkçeye çeviririm (1-2 dk).
📸 Yayınladığın her haber için story taslağı da otomatik gelir.`,
  },
  fikir: {
    title: "💡 Fikir kutusu",
    text: `<b>💡 Fikir kutusu</b>

• Aklına gelen her şeyi <b>yaz</b> ya da <b>ekran görüntüsü</b> at → fikir olarak kaydederim.
• Link atarsan sorarım → <b>💡 Fikir kutusuna at</b>.
• Daha önce benzer bir fikir kaydettiysen ⚠️ uyarırım.

📋 <b>Listeyi görmek:</b> alttaki <b>💡 Fikirlerim</b> düğmesi (ya da /fikirler)
Her fikrin yanında: <b>🖼 karusel yap</b> · <b>📷 görsel yap</b> · <b>✅ kullandım</b> · <b>🗑 sil</b>

Karusel/görsel taslağını ben hazırlarım; sen <b>✅ Instagram'da paylaş</b> demeden yayınlanmaz. Düzeltmek için taslak mesajını yanıtla.`,
  },
  story: {
    title: "📸 Story",
    text: `<b>📸 Otomatik story taslakları</b>

Şunlar olunca sana hazır story görseli gönderirim:
• 🏷 Yeni <b>kampanya</b> eklenince (15 dk içinde)
• 💼 Yeni <b>kamu ilanı</b> olan günlerde (09:00)
• 🎈 <b>Hafta sonu etkinlikleri</b> (perşembe 19:00)
• 📰 <b>Haber yayınlayınca</b>

Taslağın altındaki düğmeler:
<b>📤 Paylaş</b> → story'ye kendim atarım (link olmadan)
<b>📱 Linkli paylaş</b> → görseli + linki gönderirim, sen telefondan <i>Çıkartmalar → Bağlantı</i> ile paylaşırsın
<b>❌ Atla</b> → paylaşılmaz

Sen basmadan hiçbir şey paylaşılmaz.`,
  },
  yorum: {
    title: "💬 Yorumlar",
    text: `<b>💬 Yorum asistanı</b>

10 dakikada bir yeni Instagram yorumlarını kart olarak getiririm. Kartta yorumun türü ve uygulamadaki bilgilerden hazırladığım <b>cevap taslağı</b> olur.

<b>✅ Gönder</b> → taslağı cevap olarak gönderirim
<b>❌ Cevaplama</b> → yorumu cevapsız bırakırım
✏️ <b>Kendi cevabın:</b> kartı <b>yanıtla</b>, yazdığını gönderirim

⚠️ Taslakta uygulamada olmayan bir rakam geçerse uyarırım.

🤖 <b>Otomatik teşekkür</b> (sadece "teşekkürler 🙏" gibi bilgi içermeyen yorumlar):
<code>/otoyorum ac</code> · <code>/otoyorum kapat</code>`,
  },
  trend: {
    title: "📈 Trend",
    text: `<b>📈 Trend avcısı</b>

Her akşam <b>20:00</b>'de benzer hesaplara bakarım. Bir gönderi o hesabın ortalamasının <b>2,5 katı</b> ilgi gördüyse sana kart gönderirim: konusu, neden tuttuğu ve <b>Engelsiz Club için uyarlama fikri</b>.

<b>💡 Fikir kutusuna at</b> → fikri listene eklerim.

📋 <b>Takip listesi:</b> alttaki <b>📋 Takip listesi</b> düğmesi
➕ <b>Sayfa ekle</b> · ➖ <b>Sayfa sil</b>
🔥 <b>Viral kontrol</b> → son 30 günü hemen tarar`,
  },
  mevzuat: {
    title: "📜 Mevzuat",
    text: `<b>📜 Mevzuat bekçisi</b>

Her sabah <b>07:30</b>'da Resmî Gazete'yi ve Aile ve Sosyal Hizmetler Bakanlığı duyurularını tararım. Engelli haklarını ilgilendiren bir şey varsa yazarım:
ne değişti · kimleri etkiler · yürürlük · uygulamada güncellenecek bölüm · içerik fikri · resmî link

Bir şey yoksa mesaj atmam.

🔍 <b>İstediğin zaman taratmak:</b> alttaki <b>📜 Mevzuat tara</b> düğmesi ya da /mevzuat (son 3 güne bakar, sonucu her durumda yazar)
⚠️ Rakamları paylaşmadan önce resmî metinden kontrol et.

Sabah taraması kendiliğinden çalışır.`,
  },
  radar: {
    title: "🚀 Gündem Radarı",
    text: `<b>🚀 Gündem Radarı</b>

Her gün <b>11:00, 16:00 ve 20:00</b>'de sabah toplanan haber ve destek kayıtlarını okurum; siteleri yeniden taramam.
• Konu dışı haberleri elerim, aynı haberin farklı sitelerdeki halini <b>tek konu</b> yaparım.
• Her konuya 100 üzerinden <b>gerekçeli puan</b> veririm: güncellik 20, kitle ilgisi 25, paylaşılabilirlik 20, kaynak güvenilirliği 20, özgünlük 15.
• <b>Viral puanı</b> doğruluktan bağımsızdır. 🔴 doğrulanmamış konular yayın önerisine girmez.
• Yapay zekâ cevap vermezse konu "puan bekliyor" kalır; tahmini puan yazmam.
• Acil bir gelişme varsa kendiliğinden haber veririm.

Konuya dokun → <b>🎨 Karusel</b> · <b>🎬 Reels</b> · <b>💡 Fikre ekle</b>`,
  },
  gundem: {
    title: "🧠 Ailelerin Gündemi",
    text: `<b>🧠 Ailelerin Gündemi</b>

Ailelerin en çok sorduğu konuları bulurum. Kaynaklar: Instagram yorumları, forum, uygulamadaki hak ve destek takibi, sabah toplanan haber ve duyurular. Siteleri yeniden taramam.
• Her konuya gerekçeli öncelik puanı (100): aile ilgisi 45 · medya 25 · ivme 15 · henüz paylaşılmadı 15
• 24 saat / 7 gün / 30 gün değişimi gerçek sayımdır; karşılaştıracak veri yoksa "Yeterli veri bulunmuyor" yazarım
• Konuya dokununca ailelerin sık sorduğu sorular (kişisel bilgi çıkarılmış), kaynaklar, hedef kitle ve uygulamadaki ilgili özellik gelir

Düğmeler: 🎨 Karusel · 🎬 Reels · 📝 Haber · 📱 Story · 🔍 Detaylı · 📅 Takvim · 💾 Kaydet · 🚫 Bir daha önerme

<b>💎 Bilgi Boşluğu</b> (Raporlar altında): yabancı kaynaklarda çok, Türkçe kaynaklarda az anlatılan konular; puanın her kalemi gösterilir.
<b>🌍 Dünya Radarı</b>: Türkiye dışındaki gelişmeler; ülke, tarih, kaynak, durum ve sınırlılıkla. Türkiye'de bulunup bulunmadığını doğrulayamadığım için "doğrulanamadı" yazarım.`,
  },
  dogruluk: {
    title: "🛡️ Doğruluk",
    text: `<b>🛡️ Doğruluk Kontrolü</b>

Düğmeye bas, sonra <b>metin</b>, <b>link</b> ya da <b>ekran görüntüsü</b> gönder. Önemli iddiaları ayırır, her birini bağımsız kaynakla karşılaştırırım: uygulamanın bilgi bankası (kaynağı ve tarihiyle), resmî gov.tr sayfaları, PubMed.
🟢 doğrulandı · 🟡 kısmen · 🟠 güncelliği belirsiz · 🔴 çelişiyor · ⚪ kaynak yok

Yapay zekânın kendi bilgisi kanıt sayılmaz. Hazırladığım karusel taslakları kendiliğinden kontrol edilir; kritik bir sorun varsa <b>✅ Instagram'da paylaş</b>'a basınca ayrıca onay isterim.`,
  },
  takip: {
    title: "🧬 Takip ve hatırlatma",
    text: `<b>🧬 Araştırma Takibi</b>
Bir araştırmayı açıp <b>📌 Takibe Al</b>'a bas. Her sabah 07:10'da ClinicalTrials.gov ve PubMed'e bakarım: durum değişti mi, sonuç geldi mi, durduruldu mu, geri çekildi mi, düzeltme ya da endişe bildirimi var mı, yeni makale ya da bağımsız çalışma çıktı mı. Değişiklik olursa önceki ve yeni durumu bir kez yazarım.

<b>🗓️ Başvuru Takibi</b>
Mevzuat bekçisinin bulduğu, Fırsatlar ve Destekler kuyruğundaki ve senin eklediğin son başvuru tarihleri. <b>30, 7, 3 ve 1 gün kala</b> tek mesajda hatırlatırım. Süresi geçenler listeden düşer.`,
  },
  onay: {
    title: "📋 Yayın Onay Merkezi",
    text: `<b>📋 Yayın Onay Merkezi</b>

Hazırladığım bütün karusel ve Reels taslakları burada. Hiçbiri onayın olmadan yayınlanmaz.

✅ <b>Onayla</b> · ✏️ <b>Düzenle</b> (taslak mesajını yanıtla) · 🔄 <b>Yeniden üret</b> · 📚 <b>Kaynakları göster</b> · ❌ <b>Reddet</b> · 💾 <b>Taslaklara kaydet</b>

Onaylananlar ayrı listede durur. Karuseli Instagram'a ancak <b>✅ Instagram'da paylaş</b> düğmesiyle gönderirim. Reels videosunu sen üretip paylaşırsın.`,
  },
  ai: {
    title: "🧮 Kullanım ve maliyet",
    text: `<b>🧮 Yapay zekâ kullanımı</b>

Bütün yönetim botlarının yapay zekâ çağrılarını sayarım. <b>⚙️ Diğer → 🧮 Yapay zekâ kullanımı</b>:
• bugünkü çağrı ve metin birimi (token) sayısı
• bota ve modele göre dağılım
• günlük sınır (varsayılan 300) ve kendiliğinden çalışan işlerin payı (varsayılan 60)

Sınır dolunca iş durur ve sana yazarım; ertesi gün sıfırlanır. Toplu işler önce hafif modelleri kullanır, iyi modellerin kotası içerik üretimine kalır.

<b>⚙️ Diğer → ⚙️ Ayarlar</b>:
• her modülün yapay zekâsını aç/kapat
• aylık sınır (varsayılan 6.000 çağrı)
• Google kotası dolan modeller: kota yenilenene kadar hiç denenmez, sayacı boşuna doldurmaz
• aynı düğmeye art arda basınca iş ikinci kez başlamaz; engellenen tekrarları burada görürsün`,
  },
  komut: {
    title: "⌨️ Tüm komutlar",
    text: `<b>⌨️ Tüm komutlar</b>

/tara → popüler konuları hemen tara (SGK, sağlık, yardım, tüketici, engelli hakları)
/durum → popüler konu hafızasının özeti
<code>/ekle konu</code> → konuyu sen ver, içerik paketini hazırlayayım
/seed → başlangıç konularını yükle
/fikirler → bekleyen fikirlerin
/trend → trend avcısının takip ettiği hesaplar
<code>/trendekle kullaniciadi</code> → hesap ekle
<code>/trendsil kullaniciadi</code> → hesap çıkar
<code>/otoyorum ac</code> / <code>/otoyorum kapat</code> → teşekkür yorumlarına otomatik cevap
/mevzuat → mevzuatı hemen tara
<code>/imza Ad Soyad</code> → davet mailinin altındaki isim
/yardim → bu rehber

Komut yazmana gerek yok: link, yazı ya da fotoğraf atman yeterli, gerisini ben sorarım.`,
  },
};

export const GUIDE_INTRO = `📖 <b>Engelsiz Admin nasıl çalışır?</b>

Bana sadece <b>link</b>, <b>yazı</b> ya da <b>fotoğraf</b> at; ne yapacağımı sorarım. Gerisi kendiliğinden çalışır ve hiçbir şey senin onayın olmadan yayınlanmaz.

Bir konuya dokun, nasıl çalıştığını anlatayım 👇`;

export function guideKeyboard() {
  const k = Object.entries(GUIDE).map(([key, g]) => ({ text: g.title, callback_data: `help:${key}` }));
  const rows: Any[] = [];
  for (let i = 0; i < k.length; i += 2) rows.push(k.slice(i, i + 2));
  return { inline_keyboard: rows };
}


