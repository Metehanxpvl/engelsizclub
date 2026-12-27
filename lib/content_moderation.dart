/// Basit kullanıcı içeriği filtresi (forum, ilan, yorum).
library;

/// Yalnızca kelimenin tamamı buysa engellenir ("psikiyatri", "eksik",
/// "normal" gibi masum kelimelere takılmaması için).
const _blockedWords = {
  'amk',
  'aq',
  'piç',
  'piçi',
  'piçin',
  'piçler',
  'piçlik',
  'sik',
  'shit',
};

/// Kelime bunlardan biriyle başlıyorsa engellenir (ekli küfür biçimleri).
const _blockedPrefixes = [
  'orospu',
  'siktir',
  'siktiğ',
  'sikey',
  'siker',
  'sikik',
  'sikim',
  'sikiş',
  'yarrak',
  'gerizekalı',
  'kahpe',
  'pezevenk',
  'fuck',
  'bitch',
];

final _wordSeparator = RegExp(r'[^a-zçğıöşü0-9]+');

/// Metinde uygunsuz ifade var mı?
bool containsBlockedContent(String text) {
  // Türkçe küçük harf: "SIK SIK" → "sık sık", "SİK" değil.
  // Türkçe klavyesiz yazılan "sik sik" (sık sık) da masumdur.
  final turkish = text
      .replaceAll('İ', 'i')
      .replaceAll('I', 'ı')
      .toLowerCase()
      .replaceAll(RegExp(r'\bsik\s+sik\b'), ' ');
  for (final word in turkish.split(_wordSeparator)) {
    if (word.isEmpty) continue;
    if (_blockedWords.contains(word)) return true;
    if (_blockedPrefixes.any(word.startsWith)) return true;
    // İngilizce büyük harfli yazım: "SHIT" → "shıt" → "shit".
    final english = word.replaceAll('ı', 'i');
    if (english == 'shit' || english.startsWith('bitch')) return true;
  }
  return false;
}

/// Uygunsuz içerik varsa kullanıcıya gösterilecek mesaj.
String blockedContentMessage() =>
    'Paylaşımınız uygunsuz veya saldırgan ifadeler içeriyor. '
    'Lütfen metni düzenleyin. Engelsiz Club’da uygunsuz içeriğe sıfır tolerans uygulanır.';
