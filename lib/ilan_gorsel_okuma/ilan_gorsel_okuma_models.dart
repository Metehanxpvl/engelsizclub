import 'dart:convert';

/// İş ilanı görselinden okunan alanlar. Olmayanlar boş kalır.
class IlanGorselOkumaSonuc {
  const IlanGorselOkumaSonuc({
    this.baslik = '',
    this.kurum = '',
    this.il = '',
    this.ilce = '',
    this.meslek = '',
    this.calismaSekli = '',
    this.basvuruYontemi = '',
    this.telefon = '',
    this.eposta = '',
    this.sonBasvuruTarihi = '',
    this.aciklama = '',
    this.kaynak = '',
    this.kaynakLinki = '',
    this.gorselUrl = '',
    this.okunamayanAlanlar = const [],
  });

  final String baslik;
  final String kurum;
  final String il;
  final String ilce;
  final String meslek;
  final String calismaSekli;
  final String basvuruYontemi;
  final String telefon;
  final String eposta;
  final String sonBasvuruTarihi;
  final String aciklama;
  final String kaynak;
  final String kaynakLinki;
  final String gorselUrl;
  final List<String> okunamayanAlanlar;

  static String _s(dynamic v) {
    if (v == null) return '';
    final t = v.toString().trim();
    if (t.isEmpty || t.toLowerCase() == 'null') return '';
    return t;
  }

  factory IlanGorselOkumaSonuc.fromJson(
    Map<String, dynamic> json, {
    String gorselUrl = '',
  }) {
    final okunamayan = <String>[];
    final rawList = json['okunamayan_alanlar'] ?? json['okunamayanAlanlar'];
    if (rawList is List) {
      for (final e in rawList) {
        final t = e.toString().trim();
        if (t.isNotEmpty) okunamayan.add(t);
      }
    }
    return IlanGorselOkumaSonuc(
      baslik: _s(json['baslik']),
      kurum: _s(json['kurum_adi']).isNotEmpty
          ? _s(json['kurum_adi'])
          : _s(json['kurum']),
      il: _s(json['il']),
      ilce: _s(json['ilce']),
      meslek: _s(json['meslek']),
      calismaSekli: _s(json['calisma_tipi']).isNotEmpty
          ? _s(json['calisma_tipi'])
          : _s(json['calismaSekli']),
      basvuruYontemi: _s(json['basvuruYontemi']),
      telefon: _s(json['iletisim_telefon']).isNotEmpty
          ? _s(json['iletisim_telefon'])
          : _s(json['telefon']),
      eposta: _s(json['iletisim_eposta']).isNotEmpty
          ? _s(json['iletisim_eposta'])
          : _s(json['eposta']),
      sonBasvuruTarihi: _s(json['sonBasvuruTarihi']),
      aciklama: _s(json['aciklama']),
      kaynak: _s(json['kaynak']),
      kaynakLinki: _s(json['kaynakLinki']),
      gorselUrl: gorselUrl.trim(),
      okunamayanAlanlar: okunamayan,
    );
  }

  /// Form açıklamasına eklenecek ek satırlar (telefon/e-posta yazılmaz).
  String aciklamaIcinEkSatirlar() {
    final lines = <String>[
      if (kurum.isNotEmpty) 'Kurum: $kurum',
      if (calismaSekli.isNotEmpty) 'Çalışma şekli: $calismaSekli',
      if (basvuruYontemi.isNotEmpty) 'Başvuru: $basvuruYontemi',
      if (sonBasvuruTarihi.isNotEmpty) 'Son başvuru: $sonBasvuruTarihi',
    ];
    return lines.join('\n');
  }
}

String ilanGorselJsonFenceTemizle(String raw) {
  var s = raw.trim();
  if (s.startsWith('```')) {
    final nl = s.indexOf('\n');
    if (nl >= 0) s = s.substring(nl + 1);
    if (s.endsWith('```')) {
      s = s.substring(0, s.length - 3);
    }
  }
  s = s.trim();
  final start = s.indexOf('{');
  final end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return s.substring(start, end + 1);
  }
  return s;
}

const kIlanGorselOkumaPrompt =
    'Bu görsel bir iş ilanıdır. Görseldeki bilgileri yalnızca JSON olarak döndür, '
    'başka metin ekleme. Görselde olmayan bilgiyi uydurma, bilinmeyenleri null bırak. '
    'JSON alanları: baslik, kurum, il, ilce, meslek (Fizyoterapist, Ergoterapist vb.), '
    'calismaSekli, basvuruYontemi, telefon, eposta, sonBasvuruTarihi, aciklama.';

Map<String, dynamic>? ilanGorselGeminiAlanlari(dynamic data) {
  if (data == null) return null;
  Map<String, dynamic>? asMap(dynamic v) {
    if (v is Map) return Map<String, dynamic>.from(v);
    if (v is String) {
      final cleaned = ilanGorselJsonFenceTemizle(v);
      try {
        final decoded = jsonDecode(cleaned);
        if (decoded is Map) return Map<String, dynamic>.from(decoded);
      } catch (_) {}
    }
    return null;
  }

  final root = asMap(data);
  if (root == null) return null;
  if (root['error'] != null && root['error'].toString().trim().isNotEmpty) {
    if (root['candidates'] == null && root['fields'] == null) return null;
  }
  if (root['fields'] is Map) {
    return Map<String, dynamic>.from(root['fields'] as Map);
  }
  if (root.containsKey('baslik') ||
      root.containsKey('kurum') ||
      root.containsKey('kurum_adi') ||
      root.containsKey('meslek') ||
      root.containsKey('calisma_tipi')) {
    return root;
  }
  final candidates = root['candidates'];
  if (candidates is! List || candidates.isEmpty) return null;
  final first = candidates.first;
  if (first is! Map) return null;
  final content = first['content'];
  if (content is! Map) return null;
  final parts = content['parts'];
  if (parts is! List) return null;
  final buf = StringBuffer();
  for (final p in parts) {
    if (p is Map) {
      final t = p['text']?.toString();
      if (t != null && t.trim().isNotEmpty) buf.write(t);
    }
  }
  return asMap(buf.toString());
}
