/// Basit kullanıcı içeriği filtresi (forum, ilan, yorum).
library;

import 'services/app_catalog_service.dart';

// Asıl liste uzaktan yönetilir: app_settings.content_filter
// {"words": [...], "prefixes": [...]}. Aşağıdakiler yedektir (ayar yoksa /
// internet yoksa / biçimi bozuksa).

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

/// Türkçe küçük harf: "SIK SIK" → "sık sık", "SİK" değil.
String _lowerTr(String text) =>
    text.replaceAll('İ', 'i').replaceAll('I', 'ı').toLowerCase();

/// Uzaktan gelen listeyi okur; liste değilse null.
List<String>? _remoteList(dynamic raw) {
  if (raw is! List) return null;
  return raw
      .whereType<String>()
      .map((e) => _lowerTr(e.trim()))
      .where((e) => e.isNotEmpty)
      .toList();
}

/// Metinde uygunsuz ifade var mı?
bool containsBlockedContent(String text) => containsBlockedContentWith(
      text,
      AppCatalogService.instance.setting('content_filter'),
    );

/// [remote]: app_settings.content_filter değeri. Eksik ya da bozuksa koddaki
/// yedek liste kullanılır.
bool containsBlockedContentWith(String text, dynamic remote) {
  final map = remote is Map ? remote : const {};
  final words = _remoteList(map['words']) ?? _blockedWords;
  final prefixes = _remoteList(map['prefixes']) ?? _blockedPrefixes;

  // Türkçe klavyesiz yazılan "sik sik" (sık sık) da masumdur.
  final lowered =
      _lowerTr(text).replaceAll(RegExp(r'\bsik\s+sik\b'), ' ');
  for (final word in lowered.split(_wordSeparator)) {
    if (word.isEmpty) continue;
    if (words.contains(word)) return true;
    if (prefixes.any(word.startsWith)) return true;
    // İngilizce büyük harfli yazım: "SHIT" → "shıt" → "shit".
    final english = word.replaceAll('ı', 'i');
    if (english == 'shit' && words.contains('shit')) return true;
    if (english.startsWith('bitch') && prefixes.contains('bitch')) return true;
  }
  return false;
}

/// Uygunsuz içerik varsa kullanıcıya gösterilecek mesaj.
String blockedContentMessage() =>
    'Paylaşımınız uygunsuz veya saldırgan ifadeler içeriyor. '
    'Lütfen metni düzenleyin. Engelsiz Club’da uygunsuz içeriğe sıfır tolerans uygulanır.';
