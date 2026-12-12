import '../data/turkish_cities_data.dart';
import '../services/catalog_adapters.dart';
import 'ilan_gorsel_okuma_models.dart';

String ilanGorselFoldTr(String raw) {
  return raw
      .trim()
      .toLowerCase()
      .replaceAll('ı', 'i')
      .replaceAll('İ', 'i')
      .replaceAll('ğ', 'g')
      .replaceAll('ü', 'u')
      .replaceAll('ş', 's')
      .replaceAll('ö', 'o')
      .replaceAll('ç', 'c');
}

int ilanGorselLevenshtein(String a, String b) {
  if (a == b) return 0;
  if (a.isEmpty) return b.length;
  if (b.isEmpty) return a.length;
  final m = List<int>.generate(b.length + 1, (j) => j);
  for (var i = 1; i <= a.length; i++) {
    var prev = m[0];
    m[0] = i;
    for (var j = 1; j <= b.length; j++) {
      final tmp = m[j];
      final cost = a.codeUnitAt(i - 1) == b.codeUnitAt(j - 1) ? 0 : 1;
      m[j] = [m[j] + 1, m[j - 1] + 1, prev + cost].reduce((x, y) => x < y ? x : y);
      prev = tmp;
    }
  }
  return m[b.length];
}

String? ilanGorselEnYakin(String raw, List<String> options) {
  final needle = ilanGorselFoldTr(raw);
  if (needle.isEmpty || options.isEmpty) return null;
  String? exact;
  String? contains;
  String? closest;
  var best = 1 << 20;
  for (final o in options) {
    final h = ilanGorselFoldTr(o);
    if (h == needle) {
      exact = o;
      break;
    }
    if (contains == null && (h.contains(needle) || needle.contains(h))) {
      contains = o;
    }
    final d = ilanGorselLevenshtein(needle, h);
    if (d < best) {
      best = d;
      closest = o;
    }
  }
  if (exact != null) return exact;
  if (contains != null) return contains;
  if (closest != null && best <= 4) return closest;
  return closest;
}

String? ilanGorselMeslekEsle(String raw) {
  return ilanGorselEnYakin(raw, CatalogAdapters.uzmanlikSecenekleri());
}

String? ilanGorselIlEsle(String raw) {
  return ilanGorselEnYakin(raw, kCityNames);
}

String? ilanGorselIlEsleSiki(String raw) {
  final needle = ilanGorselFoldTr(raw);
  if (needle.isEmpty) return null;
  for (final o in kCityNames) {
    if (ilanGorselFoldTr(o) == needle) return o;
  }
  return null;
}

String? ilanGorselIlceEsleSiki(String raw, String il) {
  final needle = ilanGorselFoldTr(raw);
  if (needle.isEmpty || il.trim().isEmpty) return null;
  final ilceler = kTurkishCities[il]?.ilceler ?? const <String>[];
  for (final o in ilceler) {
    if (o == 'Tümü İlçeler') continue;
    if (ilanGorselFoldTr(o) == needle) return o;
  }
  return null;
}

String ilanGorselCalismaTipiNormalize(String raw) {
  final f = ilanGorselFoldTr(raw);
  if (f.contains('yari')) return 'Yarı zamanlı';
  if (f.contains('tam')) return 'Tam zamanlı';
  return 'belirtilmemiş';
}

IlanGorselOkumaSonuc ilanGorselEsleListeler(IlanGorselOkumaSonuc s) {
  final il = ilanGorselIlEsleSiki(s.il) ?? '';
  final ilce = il.isEmpty ? '' : (ilanGorselIlceEsleSiki(s.ilce, il) ?? '');
  return IlanGorselOkumaSonuc(
    baslik: s.baslik,
    kurum: s.kurum,
    il: il,
    ilce: ilce,
    meslek: ilanGorselMeslekEsle(s.meslek) ?? '',
    calismaSekli: ilanGorselCalismaTipiNormalize(s.calismaSekli),
    basvuruYontemi: s.basvuruYontemi,
    telefon: s.telefon,
    eposta: s.eposta,
    sonBasvuruTarihi: s.sonBasvuruTarihi,
    aciklama: s.aciklama,
    kaynak: s.kaynak,
    kaynakLinki: s.kaynakLinki,
    gorselUrl: s.gorselUrl,
    okunamayanAlanlar: s.okunamayanAlanlar,
  );
}
