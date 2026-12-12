import 'package:crypto/crypto.dart';

import '../uzman_kosesi/kurum_is_ilan_models.dart';
import 'ilan_gorsel_okuma_models.dart';

const kIlanGorselTaslakDurumBekliyor = 'bekliyor';
const kIlanGorselTaslakDurumOkunuyor = 'okunuyor';
const kIlanGorselTaslakDurumHazir = 'hazir';
const kIlanGorselTaslakDurumHata = 'hata';

String ilanGorselHashBytes(List<int> bytes) => sha256.convert(bytes).toString();

bool ilanGorselMukerrerAyni({
  required String kurum,
  required String pozisyon,
  required String il,
  required String otherKurum,
  required String otherPozisyon,
  required String otherIl,
}) {
  String n(String s) => s.trim().toLowerCase();
  if (n(kurum).isEmpty || n(pozisyon).isEmpty || n(il).isEmpty) return false;
  return n(kurum) == n(otherKurum) &&
      n(pozisyon) == n(otherPozisyon) &&
      n(il) == n(otherIl);
}

class KurumGorselTaslak {
  const KurumGorselTaslak({
    this.id = 0,
    this.gorselUrl = '',
    this.gorselHash = '',
    this.baslik = '',
    this.kurumAdi = '',
    this.il = '',
    this.ilce = '',
    this.calismaTipi = 'belirtilmemiş',
    this.telefon = '',
    this.eposta = '',
    this.aciklama = '',
    this.okunamayanAlanlar = const [],
    this.durum = kIlanGorselTaslakDurumBekliyor,
    this.hataMesaji = '',
    this.hashUyarisi = false,
    this.mukerrerUyarisi = false,
  });

  final int id;
  final String gorselUrl;
  final String gorselHash;
  final String baslik;
  final String kurumAdi;
  final String il;
  final String ilce;
  final String calismaTipi;
  final String telefon;
  final String eposta;
  final String aciklama;
  final List<String> okunamayanAlanlar;
  final String durum;
  final String hataMesaji;
  final bool hashUyarisi;
  final bool mukerrerUyarisi;

  bool get hazir => durum == kIlanGorselTaslakDurumHazir;
  bool get hata => durum == kIlanGorselTaslakDurumHata;

  KurumGorselTaslak copyWith({
    int? id,
    String? gorselUrl,
    String? gorselHash,
    String? baslik,
    String? kurumAdi,
    String? il,
    String? ilce,
    String? calismaTipi,
    String? telefon,
    String? eposta,
    String? aciklama,
    List<String>? okunamayanAlanlar,
    String? durum,
    String? hataMesaji,
    bool? hashUyarisi,
    bool? mukerrerUyarisi,
  }) =>
      KurumGorselTaslak(
        id: id ?? this.id,
        gorselUrl: gorselUrl ?? this.gorselUrl,
        gorselHash: gorselHash ?? this.gorselHash,
        baslik: baslik ?? this.baslik,
        kurumAdi: kurumAdi ?? this.kurumAdi,
        il: il ?? this.il,
        ilce: ilce ?? this.ilce,
        calismaTipi: calismaTipi ?? this.calismaTipi,
        telefon: telefon ?? this.telefon,
        eposta: eposta ?? this.eposta,
        aciklama: aciklama ?? this.aciklama,
        okunamayanAlanlar: okunamayanAlanlar ?? this.okunamayanAlanlar,
        durum: durum ?? this.durum,
        hataMesaji: hataMesaji ?? this.hataMesaji,
        hashUyarisi: hashUyarisi ?? this.hashUyarisi,
        mukerrerUyarisi: mukerrerUyarisi ?? this.mukerrerUyarisi,
      );

  factory KurumGorselTaslak.fromOkuma({
    required IlanGorselOkumaSonuc s,
    required String gorselUrl,
    required String gorselHash,
    int id = 0,
    bool hashUyarisi = false,
    bool mukerrerUyarisi = false,
  }) {
    return KurumGorselTaslak(
      id: id,
      gorselUrl: gorselUrl,
      gorselHash: gorselHash,
      baslik: s.baslik.isNotEmpty ? s.baslik : s.meslek,
      kurumAdi: s.kurum,
      il: s.il,
      ilce: s.ilce,
      calismaTipi: s.calismaSekli,
      telefon: s.telefon,
      eposta: s.eposta,
      aciklama: s.aciklama,
      okunamayanAlanlar: s.okunamayanAlanlar,
      durum: kIlanGorselTaslakDurumHazir,
      hashUyarisi: hashUyarisi,
      mukerrerUyarisi: mukerrerUyarisi,
    );
  }

  factory KurumGorselTaslak.fromJson(Map<String, dynamic> json) {
    final raw = json['okunamayan_alanlar'];
    final okunamayan = <String>[];
    if (raw is List) {
      for (final e in raw) {
        final t = e.toString().trim();
        if (t.isNotEmpty) okunamayan.add(t);
      }
    }
    return KurumGorselTaslak(
      id: (json['id'] as num?)?.toInt() ?? 0,
      gorselUrl: json['gorsel_url']?.toString().trim() ?? '',
      gorselHash: json['gorsel_hash']?.toString().trim() ?? '',
      baslik: json['baslik']?.toString().trim() ?? '',
      kurumAdi: json['kurum_adi']?.toString().trim() ?? '',
      il: json['il']?.toString().trim() ?? '',
      ilce: json['ilce']?.toString().trim() ?? '',
      calismaTipi: json['calisma_tipi']?.toString().trim().isNotEmpty == true
          ? json['calisma_tipi'].toString().trim()
          : 'belirtilmemiş',
      telefon: json['iletisim_telefon']?.toString().trim() ?? '',
      eposta: json['iletisim_eposta']?.toString().trim() ?? '',
      aciklama: json['aciklama']?.toString().trim() ?? '',
      okunamayanAlanlar: okunamayan,
      durum: json['durum']?.toString().trim().isNotEmpty == true
          ? json['durum'].toString().trim()
          : kIlanGorselTaslakDurumBekliyor,
      hataMesaji: json['hata_mesaji']?.toString().trim() ?? '',
    );
  }

  Map<String, dynamic> toPayload({required String ownerId, required String ownerEmail}) {
    return {
      if (id > 0) 'id': id,
      'owner_id': ownerId,
      'owner_email': ownerEmail,
      'gorsel_url': gorselUrl,
      'gorsel_hash': gorselHash,
      'baslik': baslik,
      'kurum_adi': kurumAdi,
      'il': il,
      'ilce': ilce,
      'calisma_tipi': calismaTipi,
      'iletisim_telefon': telefon,
      'iletisim_eposta': eposta,
      'aciklama': aciklama,
      'okunamayan_alanlar': okunamayanAlanlar,
      'durum': durum,
      'hata_mesaji': hataMesaji,
    };
  }

  KurumIsIlani toKurumIlani() {
    final calisma = <String>[];
    if (calismaTipi == 'Tam zamanlı' || calismaTipi == 'Yarı zamanlı') {
      calisma.add(calismaTipi);
    }
    final aciklamaSatirlari = <String>[
      if (aciklama.trim().isNotEmpty) aciklama.trim(),
      if (eposta.trim().isNotEmpty) 'E-posta: ${eposta.trim()}',
    ];
    return KurumIsIlani(
      kurumAdi: kurumAdi,
      arananMeslek: baslik,
      il: il,
      ilce: ilce,
      photoUrl: gorselUrl,
      aciklama: aciklamaSatirlari.join('\n'),
      calismaSekli: calisma,
      telefon: telefon,
      status: 'draft',
      gorselKaynakli: true,
      gorselHash: gorselHash,
    );
  }
}
