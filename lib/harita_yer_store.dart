import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'data/centers_data.dart';
import 'iyilik_market_store.dart';
import 'kredi_store.dart';
import 'services/r2_config.dart';
import 'user_cloud_store.dart';
import 'utils/async_timeout.dart';

const kHaritaYerBildirimPerOdul = 1;
const kHaritaErisimKategori = 'Erişilebilirlik';
const kHaritaYerKategoriSecenekleri = <String>[
  'Özel Eğitim',
  'Fizik Tedavi',
  'Medikal',
];
const kHaritaErisimSecenekleri = <String>[
  'Rampa',
  'Engelli WC',
  'Asansör',
  'Düz giriş',
  'Engelli otopark',
];

bool haritaNoteFotoUrlOk(String url) {
  final raw = url.trim();
  if (!raw.startsWith('https://')) return false;
  if (raw.length < 16 || raw.length > 500) return false;
  if (raw.contains(' ') || raw.contains('..')) return false;
  return true;
}

/// Göreli R2 object key → public HTTPS; zaten https ise olduğu gibi.
String haritaNormalizePhotoUrl(String raw) {
  final s = raw.trim();
  if (s.isEmpty) return '';
  if (s.startsWith('https://')) return s;
  if (s.contains('://')) return '';
  final key = s.replaceFirst(RegExp(r'^/+'), '');
  if (key.isEmpty || key.contains('..') || key.contains(' ')) return '';
  if (key.startsWith('map-photos/') ||
      key.startsWith('ilanlar/') ||
      key.contains('/')) {
    return R2Config.publicObjectUrl(key);
  }
  return '';
}

String haritaEncodeErisimNote(
  Iterable<String> selected,
  String extra, {
  Iterable<String> photoUrls = const [],
}) {
  final parts = <String>[];
  final tags = [
    for (final t in kHaritaErisimSecenekleri)
      if (selected.contains(t)) t,
  ];
  if (tags.isNotEmpty) parts.add('Erişim: ${tags.join(', ')}');
  for (final raw in photoUrls) {
    final url = haritaNormalizePhotoUrl(raw);
    if (haritaNoteFotoUrlOk(url)) parts.add('Foto: $url');
  }
  final extraTrim = extra.trim();
  if (extraTrim.isNotEmpty) parts.add(extraTrim);
  return parts.join('\n');
}

List<String> haritaParseErisimTags(String note) {
  final lines = note.split('\n');
  final tagged = lines.cast<String>().where((l) {
    final s = l.trim().toLowerCase();
    return s.startsWith('erişim:') || s.startsWith('erisim:');
  });
  final line = tagged.isEmpty ? '' : tagged.first;
  if (line.isEmpty) {
    final hay = haritaFoldName(note);
    return [
      for (final t in kHaritaErisimSecenekleri)
        if (hay.contains(haritaFoldName(t))) t,
    ];
  }
  final rest = line.replaceFirst(RegExp(r'^[Ee]ri[şsS]im:\s*'), '');
  final parts = rest.split(',').map(haritaFoldName).toSet();
  return [
    for (final t in kHaritaErisimSecenekleri)
      if (parts.contains(haritaFoldName(t))) t,
  ];
}

List<String> haritaParseFotoUrls(String note) {
  return [
    for (final line in note.split('\n'))
      if (line.trim().toLowerCase().startsWith('foto:'))
        haritaNormalizePhotoUrl(line.trim().substring(5).trim()),
  ].where(haritaNoteFotoUrlOk).toList();
}

String haritaErisimNoteBody(String note) {
  return note
      .split('\n')
      .where((l) {
        final s = l.trim().toLowerCase();
        return s.isNotEmpty &&
            !s.startsWith('erişim:') &&
            !s.startsWith('erisim:') &&
            !s.startsWith('foto:');
      })
      .join('\n')
      .trim();
}

/// Üye bildirimi pinleri (Google Places 800000’den başlar).
const kHaritaUyeYerIdBase = 8000000;

bool isHaritaUyeYeri(int id) => id >= kHaritaUyeYerIdBase;

final Map<String, List<String>> haritaIndexedNotePhotos = {};

String haritaYerSourceKey({
  required String name,
  required double lat,
  required double lng,
}) {
  return '${haritaFoldName(name)}|'
      '${lat.toStringAsFixed(5)}|'
      '${lng.toStringAsFixed(5)}';
}

void _mergeIndexedNotePhotos(String key, Iterable<String> urls) {
  final next = [
    for (final u in urls) haritaNormalizePhotoUrl(u),
  ].where(haritaNoteFotoUrlOk).toList();
  if (next.isEmpty) return;
  final prev = haritaIndexedNotePhotos[key] ?? const <String>[];
  final seen = {...prev};
  final merged = [...prev];
  for (final u in next) {
    if (seen.add(u)) merged.add(u);
  }
  haritaIndexedNotePhotos[key] = merged;
}

void indexHaritaNotePhotos(HaritaYerBildirim item) {
  final urls = haritaParseFotoUrls(item.note);
  final key = haritaYerSourceKey(
    name: item.name,
    lat: item.lat,
    lng: item.lng,
  );
  if (urls.isEmpty) {
    haritaIndexedNotePhotos.remove(key);
    return;
  }
  haritaIndexedNotePhotos[key] = urls;
}

/// Bildirim sonrası Google/katalog pin anahtarına da Foto URL'lerini yazar.
void indexHaritaNotePhotosAtCoords({
  required String name,
  required double lat,
  required double lng,
  required Iterable<String> photoUrls,
}) {
  final key = haritaYerSourceKey(name: name, lat: lat, lng: lng);
  _mergeIndexedNotePhotos(key, photoUrls);
}

final Map<int, HaritaYerBildirim> haritaUyeYerByCenterId = {};

void indexHaritaUyeYer(HaritaYerBildirim item) {
  indexHaritaNotePhotos(item);
  if (item.id <= 0) return;
  haritaUyeYerByCenterId[kHaritaUyeYerIdBase + item.id] = item;
}

void unindexHaritaUyeYer(int dbId) {
  if (dbId <= 0) return;
  final item = haritaUyeYerByCenterId.remove(kHaritaUyeYerIdBase + dbId);
  if (item == null) return;
  haritaIndexedNotePhotos.remove(
    haritaYerSourceKey(name: item.name, lat: item.lat, lng: item.lng),
  );
}

bool haritaYerSahibiMi(int centerId, String email) {
  final item = haritaUyeYerByCenterId[centerId];
  final owner = (item?.userEmail ?? '').trim().toLowerCase();
  final me = email.trim().toLowerCase();
  return owner.isNotEmpty && me.isNotEmpty && owner == me;
}

/// Haritada işaretlenen yer / otomatik ad — Google mekân adıyla eşleşmez.
bool haritaYerNameIsGeneric(String name) {
  final f = haritaFoldName(name);
  return f.isEmpty ||
      f.contains('haritada isaretlenen') ||
      f.contains('isaretlenen yer') ||
      f.endsWith(' isaretlenen yer');
}

/// Üye bildirimi ile Google/katalog pini aynı mekân mı (yaklaşık 180 m).
const kHaritaYerMatchKm = 0.18;

bool haritaYerAyniMekan(MetoCenter center, HaritaYerBildirim item) {
  if (isHaritaUyeYeri(center.id) &&
      haritaUyeYerByCenterId[center.id]?.id == item.id) {
    return true;
  }
  if (item.lat == 0 && item.lng == 0) return false;
  final km = geoDistanceKm(center.lat, center.lng, item.lat, item.lng);
  if (km > kHaritaYerMatchKm) return false;
  final placeName = haritaFoldName(center.name);
  final itemName = haritaFoldName(item.name);
  final namesMatch = placeName.isNotEmpty &&
      itemName.isNotEmpty &&
      (placeName == itemName ||
          placeName.contains(itemName) ||
          itemName.contains(placeName));
  final nearbyOk = haritaYerNameIsGeneric(item.name) || km <= 0.08;
  return namesMatch || nearbyOk;
}

List<HaritaYerBildirim> haritaYerBildirimleriForCenter(MetoCenter center) {
  return [
    for (final item in haritaUyeYerByCenterId.values)
      if (haritaYerAyniMekan(center, item)) item,
  ];
}

/// Aynı mekânı bildiren benzersiz kişi sayısı.
int haritaYerBildirimSayisi(MetoCenter center) {
  final seen = <String>{};
  var n = 0;
  for (final item in haritaYerBildirimleriForCenter(center)) {
    final mail = item.userEmail.trim().toLowerCase();
    final key = mail.isEmpty ? 'id:${item.id}' : mail;
    if (seen.add(key)) n++;
  }
  return n;
}

String haritaYerBildirimSayisiLabel(int n) {
  if (n <= 0) return '';
  return n == 1 ? '1 kişi bildirdi' : '$n kişi bildirdi';
}

/// Her erişim özelliğini kaç benzersiz kişi işaretledi.
Map<String, int> haritaYerOzellikSayilari(MetoCenter center) {
  final usersByTag = <String, Set<String>>{};
  for (final item in haritaYerBildirimleriForCenter(center)) {
    final mail = item.userEmail.trim().toLowerCase();
    final who = mail.isEmpty ? 'id:${item.id}' : mail;
    for (final tag in haritaParseErisimTags(item.note)) {
      usersByTag.putIfAbsent(tag, () => {}).add(who);
    }
  }
  return {
    for (final t in kHaritaErisimSecenekleri)
      if ((usersByTag[t]?.length ?? 0) > 0) t: usersByTag[t]!.length,
  };
}

String haritaYerOzellikLabel(String tag, int n) {
  if (n <= 0) return tag;
  return n == 1 ? '$tag · 1 kişi' : '$tag · $n kişi';
}

HaritaYerBildirim? findHaritaYerForCenter(MetoCenter center) {
  if (isHaritaUyeYeri(center.id)) {
    final own = haritaUyeYerByCenterId[center.id];
    if (own != null) return own;
  }
  HaritaYerBildirim? best;
  var bestKm = kHaritaYerMatchKm;
  for (final item in haritaYerBildirimleriForCenter(center)) {
    final km = geoDistanceKm(center.lat, center.lng, item.lat, item.lng);
    if (km <= bestKm) {
      bestKm = km;
      best = item;
    }
  }
  return best;
}

void indexHaritaNotePhotosForPlace(MetoCenter place, HaritaYerBildirim item) {
  final urls = haritaParseFotoUrls(item.note);
  if (urls.isEmpty) return;
  _mergeIndexedNotePhotos(
    haritaYerSourceKey(name: place.name, lat: place.lat, lng: place.lng),
    urls,
  );
}

/// Google/katalog detayına üyenin rampa/WC/not/fotoğrafını işler.
MetoCenter overlayHaritaYerBildirimi(MetoCenter place) {
  final item = findHaritaYerForCenter(place);
  if (item == null) return place;
  final reported = item.toCenter();
  indexHaritaNotePhotosForPlace(place, item);
  for (final other in haritaYerBildirimleriForCenter(place)) {
    indexHaritaNotePhotosForPlace(place, other);
  }
  final tagSet = <String>{
    for (final m in haritaYerBildirimleriForCenter(place))
      ...haritaParseErisimTags(m.note),
  };
  final tags = [
    for (final t in kHaritaErisimSecenekleri)
      if (tagSet.contains(t)) t,
  ];
  final extra = haritaErisimNoteBody(item.note);
  final keepPlaceName =
      haritaYerNameIsGeneric(item.name) && place.name.trim().isNotEmpty;
  final placePhone = place.phone.trim();
  return MetoCenter(
    id: reported.id,
    city: place.city.trim().isEmpty ? item.city : place.city,
    ilce: place.ilce,
    name: keepPlaceName
        ? place.name
        : (item.name.trim().isNotEmpty ? item.name : place.name),
    category: reported.category,
    address: (place.address.trim().isEmpty || place.address.trim() == '—')
        ? reported.address
        : place.address,
    phone: (placePhone.isEmpty || placePhone == '—') ? item.phone : place.phone,
    hours: extra.isNotEmpty ? extra : reported.hours,
    services: tags.isNotEmpty ? tags : reported.services,
    rating: place.rating,
    reviews: place.reviews,
    color: reported.color,
    lat: place.lat != 0 ? place.lat : item.lat,
    lng: place.lng != 0 ? place.lng : item.lng,
  );
}

String haritaFoldName(String raw) {
  const tr = <String, String>{
    'ç': 'c',
    'Ç': 'c',
    'ğ': 'g',
    'Ğ': 'g',
    'ı': 'i',
    'I': 'i',
    'İ': 'i',
    'ö': 'o',
    'Ö': 'o',
    'ş': 's',
    'Ş': 's',
    'ü': 'u',
    'Ü': 'u',
  };
  final buf = StringBuffer();
  for (final rune in raw.trim().runes) {
    final ch = String.fromCharCode(rune);
    buf.write(tr[ch] ?? ch.toLowerCase());
  }
  return buf
      .toString()
      .replaceAll(RegExp(r'[^a-z0-9]+'), ' ')
      .replaceAll(RegExp(r'\s+'), ' ')
      .trim();
}

bool haritaYerMatchesQuery(
  String query, {
  required String name,
  String category = '',
  String address = '',
  String ilce = '',
  List<String> services = const [],
}) {
  final q = haritaFoldName(query);
  if (q.isEmpty) return true;
  final hay = haritaFoldName(
    [name, category, address, ilce, ...services].join(' '),
  );
  return hay.contains(q);
}

bool haritaIyilikOdulThisReport(int reportCount) => reportCount > 0;

/// Haritada isimsiz pin: aynı şehirde her işaret aynı ada düşmesin.
String haritaYerBildirimAdi({
  required String name,
  required String city,
  double lat = 0,
  double lng = 0,
}) {
  final n = name.trim();
  final folded = n.toLowerCase();
  final generic = n.isEmpty ||
      n == '—' ||
      n.length < 3 ||
      folded.contains('haritada işaretlenen');
  if (!generic) return n;
  final cityName = city.trim().isEmpty ? 'Konum' : city.trim();
  final base = '$cityName — haritada işaretlenen yer';
  if (lat.abs() < 1e-5 && lng.abs() < 1e-5) return base;
  return '$base (${lat.toStringAsFixed(4)}, ${lng.toStringAsFixed(4)})';
}

int haritaIyilikKalan(int reportCount) =>
    reportCount > 0 ? 0 : kHaritaYerBildirimPerOdul;

Color haritaYerColor(String category) => switch (category) {
      'Fizik Tedavi' => const Color(0xFF1A6B4A),
      'Özel Eğitim' => const Color(0xFF2563EB),
      'Medikal' => const Color(0xFFF4A832),
      kHaritaErisimKategori => const Color(0xFF0F766E),
      _ => const Color(0xFF0F766E),
    };

List<String> haritaYerServices(String category) => switch (category) {
      'Fizik Tedavi' => ['Fizyoterapi', 'Rehabilitasyon'],
      'Özel Eğitim' => ['Özel Eğitim', 'Destek Eğitimi'],
      'Medikal' => ['Medikal Malzeme', 'Ortez / Protez'],
      kHaritaErisimKategori => List<String>.from(kHaritaErisimSecenekleri),
      _ => ['Rehabilitasyon', 'Danışmanlık'],
    };

class HaritaYerBildirim {
  const HaritaYerBildirim({
    required this.id,
    required this.name,
    required this.category,
    required this.city,
    this.ilce = '',
    this.address = '',
    this.phone = '',
    this.note = '',
    this.userEmail = '',
    this.lat = 0,
    this.lng = 0,
  });

  final int id;
  final String name;
  final String category;
  final String city;
  final String ilce;
  final String address;
  final String phone;
  final String note;
  final String userEmail;
  final double lat;
  final double lng;

  HaritaYerBildirim copyWith({String? note}) => HaritaYerBildirim(
        id: id,
        name: name,
        category: category,
        city: city,
        ilce: ilce,
        address: address,
        phone: phone,
        note: note ?? this.note,
        userEmail: userEmail,
        lat: lat,
        lng: lng,
      );

  MetoCenter toCenter() {
    indexHaritaUyeYer(this);
    final tags = haritaParseErisimTags(note);
    final extra = haritaErisimNoteBody(note);
    final isErisim =
        tags.isNotEmpty || category == kHaritaErisimKategori;
    final cat = isErisim
        ? kHaritaErisimKategori
        : (kHaritaYerKategoriSecenekleri.contains(category)
            ? category
            : kHaritaErisimKategori);
    return MetoCenter(
      id: kHaritaUyeYerIdBase + id,
      city: city,
      ilce: ilce.trim().isEmpty ? '—' : ilce.trim(),
      name: name,
      category: cat,
      address: address.trim().isEmpty ? city : address.trim(),
      phone: phone,
      hours: extra,
      services: tags.isNotEmpty
          ? tags
          : (isErisim
              ? const <String>['Erişilebilirlik bildirimi']
              : haritaYerServices(cat)),
      rating: 0,
      reviews: 0,
      color: haritaYerColor(cat),
      lat: lat,
      lng: lng,
    );
  }

  factory HaritaYerBildirim.fromJson(Map<String, dynamic> json) {
    return HaritaYerBildirim(
      id: (json['id'] as num?)?.toInt() ?? 0,
      name: json['name']?.toString() ?? '',
      category: json['category']?.toString() ?? kHaritaErisimKategori,
      city: json['city']?.toString() ?? '',
      ilce: json['ilce']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      phone: json['phone']?.toString() ?? '',
      note: json['note']?.toString() ?? '',
      userEmail: (json['user_email']?.toString() ?? '').trim().toLowerCase(),
      lat: (json['lat'] as num?)?.toDouble() ?? 0,
      lng: (json['lng'] as num?)?.toDouble() ?? 0,
    );
  }
}

class HaritaYerBildirResult {
  const HaritaYerBildirResult({
    required this.item,
    required this.reportCount,
    required this.awarded,
    this.newBalance,
  });

  final HaritaYerBildirim item;
  final int reportCount;
  final bool awarded;
  final int? newBalance;
}

bool _rpcSignatureMissing(Object e) {
  final s = e.toString().toLowerCase();
  return s.contains('could not find the function') ||
      s.contains('schema cache') ||
      s.contains('pgrst202') ||
      s.contains('pgrst203');
}

String _schemaError(Object e) {
  var s = e.toString();
  s = s.replaceFirst(RegExp(r'^PostgrestException\(', caseSensitive: false), '');
  s = s.replaceFirst(RegExp(r'^Exception: '), '');
  s = s.replaceFirst(RegExp(r'^Bad state: '), '');
  if (s.endsWith(')')) s = s.substring(0, s.length - 1);
  final low = s.toLowerCase();
  if (low.contains('zaten bildirdiniz') || low.contains('unique_violation')) {
    return 'Bu konumu daha önce bildirdiniz.';
  }
  if (low.contains('harita_yer_guncelle') ||
      low.contains('harita_yer_sil') ||
      low.contains('harita_yer_bildirimleri') ||
      (low.contains('does not exist') && !low.contains('harita_yer_bildir'))) {
    return 'Yer bildirimi için Supabase’de harita_yer_bildirimleri.sql dosyasını çalıştırın.';
  }
  if (_rpcSignatureMissing(e) || low.contains('harita_yer_bildir')) {
    return 'Yer kaydı alınamadı. Sayfayı yenileyip tekrar deneyin.';
  }
  return s.trim();
}

Future<List<MetoCenter>> loadHaritaYerBildirimleri({String? city}) async {
  try {
    final cityName = (city ?? '').trim();
    final want = haritaFoldName(cityName);
    final rows = await withNetworkTimeout(
      () async {
        try {
          return await Supabase.instance.client
              .from('harita_yer_bildirimleri')
              .select(
                'id, name, category, city, ilce, address, phone, note, lat, lng, user_email',
              )
              .order('created_at', ascending: false)
              .limit(400);
        } catch (_) {
          return await Supabase.instance.client
              .from('harita_yer_bildirimleri')
              .select(
                'id, name, category, city, ilce, address, phone, note, lat, lng',
              )
              .order('created_at', ascending: false)
              .limit(400);
        }
      }(),
      message: 'Yer bildirimleri alınamadı.',
    );
    if (rows is! List) return const [];
    final out = <MetoCenter>[];
    for (final raw in rows) {
      if (raw is! Map) continue;
      final item = HaritaYerBildirim.fromJson(Map<String, dynamic>.from(raw));
      item.toCenter();
      if (want.isNotEmpty && haritaFoldName(item.city) != want) continue;
      out.add(item.toCenter());
    }
    return out;
  } catch (_) {
    return const [];
  }
}

Future<HaritaYerBildirResult> submitHaritaYerBildirimi({
  required String email,
  required String name,
  required String category,
  required String city,
  String ilce = '',
  String address = '',
  String phone = '',
  String note = '',
  double lat = 0,
  double lng = 0,
  String userType = '',
}) async {
  final user = Supabase.instance.client.auth.currentUser;
  if (user == null) {
    throw StateError('Yer bildirmek için giriş yapın.');
  }
  final trimmed = name.trim();
  if (trimmed.length < 3) {
    throw StateError('Yer adı en az 3 karakter olmalı.');
  }
  if (city.trim().isEmpty) {
    throw StateError('İl seçin.');
  }
  final cat = category.trim().isEmpty
      ? kHaritaErisimKategori
      : category.trim();
  final role = normalizedUserType(userType);
  final params = <String, dynamic>{
    'p_name': trimmed,
    'p_category': cat,
    'p_city': city.trim(),
    'p_ilce': ilce.trim(),
    'p_address': address.trim(),
    'p_phone': phone.trim(),
    'p_note': note.trim(),
    'p_lat': lat,
    'p_lng': lng,
    'p_user_type': role,
  };
  try {
    Future<dynamic> call(Map<String, dynamic> body) => withNetworkTimeout(
      Supabase.instance.client.rpc('harita_yer_bildir', params: body),
      message: 'Yer bildirilemedi.',
    );
    dynamic raw;
    try {
      raw = await call(params);
    } catch (e) {
      if (!_rpcSignatureMissing(e)) rethrow;
      final fallback = Map<String, dynamic>.from(params)..remove('p_user_type');
      raw = await call(fallback);
    }
    final map = _asMap(raw);
    if (map == null) {
      throw StateError('Yer kaydedilemedi.');
    }
    final id = (map['id'] as num?)?.toInt() ?? 0;
    final count = (map['report_count'] as num?)?.toInt() ?? 0;
    final market = await awardIyilikMarketPuan(
      email: email,
      userType: role,
    );
    return HaritaYerBildirResult(
      item: HaritaYerBildirim(
        id: id,
        name: trimmed,
        category: cat,
        city: city.trim(),
        ilce: ilce.trim(),
        address: address.trim(),
        phone: phone.trim(),
        note: note.trim(),
        userEmail: email.trim().toLowerCase(),
        lat: lat,
        lng: lng,
      ),
      reportCount: count,
      awarded: market != null,
      newBalance: market,
    );
  } catch (e) {
    if (e is StateError) rethrow;
    throw StateError(_schemaError(e));
  }
}

Future<HaritaYerBildirResult> updateHaritaYerBildirimi({
  required HaritaYerBildirim existing,
  required String note,
}) async {
  final user = Supabase.instance.client.auth.currentUser;
  if (user == null) {
    throw StateError('Yer bildirimini değiştirmek için giriş yapın.');
  }
  if (existing.id <= 0) {
    throw StateError('Geçersiz yer bildirimi.');
  }
  final nextNote = note.trim();
  try {
    try {
      await withNetworkTimeout(
        Supabase.instance.client.rpc(
          'harita_yer_guncelle',
          params: {
            'p_id': existing.id,
            'p_note': nextNote,
          },
        ),
        message: 'Yer bildirimi güncellenemedi.',
      );
    } catch (e) {
      if (_schemaError(e).contains('harita_yer_bildirimleri.sql')) {
        await withNetworkTimeout(
          Supabase.instance.client
              .from('harita_yer_bildirimleri')
              .update({'note': nextNote})
              .eq('id', existing.id),
          message: 'Yer bildirimi güncellenemedi.',
        );
      } else {
        rethrow;
      }
    }
    final item = existing.copyWith(note: nextNote);
    item.toCenter();
    return HaritaYerBildirResult(
      item: item,
      reportCount: 0,
      awarded: false,
    );
  } catch (e) {
    if (e is StateError) rethrow;
    throw StateError(_schemaError(e));
  }
}

Future<void> deleteHaritaYerBildirimi(int id) async {
  final user = Supabase.instance.client.auth.currentUser;
  if (user == null) {
    throw StateError('Yer bildirimini silmek için giriş yapın.');
  }
  if (id <= 0) {
    throw StateError('Geçersiz yer bildirimi.');
  }
  try {
    try {
      await withNetworkTimeout(
        Supabase.instance.client.rpc(
          'harita_yer_sil',
          params: {'p_id': id},
        ),
        message: 'Yer bildirimi silinemedi.',
      );
    } catch (e) {
      if (_schemaError(e).contains('harita_yer_bildirimleri.sql')) {
        await withNetworkTimeout(
          Supabase.instance.client
              .from('harita_yer_bildirimleri')
              .delete()
              .eq('id', id),
          message: 'Yer bildirimi silinemedi.',
        );
      } else {
        rethrow;
      }
    }
    unindexHaritaUyeYer(id);
  } catch (e) {
    if (e is StateError) rethrow;
    throw StateError(_schemaError(e));
  }
}

Map<String, dynamic>? _asMap(dynamic raw) {
  if (raw is Map) return Map<String, dynamic>.from(raw);
  if (raw is List && raw.isNotEmpty && raw.first is Map) {
    return Map<String, dynamic>.from(raw.first as Map);
  }
  return null;
}

/// KVKK: "Şakir Çaykara" → "Ş**** Ç******"; tek ad → "A****"; boş → "Kullanıcı".
String maskHaritaReporterName(String raw) {
  final parts = raw
      .trim()
      .split(RegExp(r'\s+'))
      .where((p) => p.isNotEmpty)
      .toList();
  if (parts.isEmpty) return 'Kullanıcı';
  String maskWord(String word) {
    final w = word.trim();
    if (w.isEmpty) return '****';
    final first = w[0].toUpperCase();
    final rest = w.length > 1 ? List.filled(w.length - 1, '*').join() : '';
    return '$first$rest';
  }
  return parts.map(maskWord).join(' ');
}

String haritaRelativeTimeTr(DateTime? createdAt) {
  if (createdAt == null) return 'Az önce';
  final diff = DateTime.now().difference(createdAt.toLocal());
  if (diff.inMinutes < 1) return 'Az önce';
  if (diff.inMinutes < 60) return '${diff.inMinutes} dk önce';
  if (diff.inHours < 24) return '${diff.inHours} saat önce';
  if (diff.inDays < 7) return '${diff.inDays} gün önce';
  final d = createdAt.toLocal();
  return '${d.day}.${d.month}.${d.year}';
}

class HaritaSonBildirilenYer {
  const HaritaSonBildirilenYer({
    required this.id,
    required this.name,
    required this.city,
    this.ilce = '',
    this.note = '',
    this.userEmail = '',
    this.reporterName = '',
    this.createdAt,
  });

  final int id;
  final String name;
  final String city;
  final String ilce;
  final String note;
  final String userEmail;
  final String reporterName;
  final DateTime? createdAt;

  String get maskedReporter => maskHaritaReporterName(reporterName);

  String get relativeTime => haritaRelativeTimeTr(createdAt);

  List<String> get accessTags => haritaParseErisimTags(note);

  /// Note içindeki `Foto: https://…` satırları (normalize edilmiş).
  List<String> get photoUrls => haritaParseFotoUrls(note);

  String get placeLine {
    final n = name.trim().isEmpty ? 'Yer' : name.trim();
    final c = city.trim();
    final i = ilce.trim();
    if (c.isEmpty && i.isEmpty) return n;
    if (i.isEmpty) return '$n • $c';
    if (c.isEmpty) return '$n • $i';
    return '$n • $c/$i';
  }
}

class HaritaSonBildirilenResult {
  const HaritaSonBildirilenResult({
    required this.items,
    required this.totalCount,
  });

  final List<HaritaSonBildirilenYer> items;
  final int totalCount;
}

Future<int> countHaritaYerBildirimleri() async {
  try {
    return await withNetworkTimeout(
      Supabase.instance.client
          .from('harita_yer_bildirimleri')
          .count(CountOption.exact),
      message: 'Yer bildirimi sayısı alınamadı.',
    );
  } catch (_) {
    return 0;
  }
}

/// Son 5 yer bildirimi + toplam sayı (harita listesinin üstü).
Future<HaritaSonBildirilenResult> loadSonBildirilenYerler({
  int limit = 5,
}) async {
  try {
    final rowsFuture = withNetworkTimeout(
      () async {
        try {
          return await Supabase.instance.client
              .from('harita_yer_bildirimleri')
              .select(
                'id, name, city, ilce, note, user_email, created_at',
              )
              .order('created_at', ascending: false)
              .limit(limit);
        } catch (_) {
          return await Supabase.instance.client
              .from('harita_yer_bildirimleri')
              .select('id, name, city, ilce, note, created_at')
              .order('created_at', ascending: false)
              .limit(limit);
        }
      }(),
      message: 'Son bildirilen yerler alınamadı.',
    );
    final countFuture = countHaritaYerBildirimleri();
    final results = await Future.wait([rowsFuture, countFuture]);
    final rows = results[0];
    final total = results[1] as int;
    if (rows is! List) {
      return HaritaSonBildirilenResult(items: const [], totalCount: total);
    }

    final emails = <String>[];
    final parsed = <HaritaSonBildirilenYer>[];
    for (final raw in rows) {
      if (raw is! Map) continue;
      final m = Map<String, dynamic>.from(raw);
      final email = (m['user_email']?.toString() ?? '').trim().toLowerCase();
      if (email.isNotEmpty) emails.add(email);
      parsed.add(
        HaritaSonBildirilenYer(
          id: (m['id'] as num?)?.toInt() ?? 0,
          name: m['name']?.toString() ?? '',
          city: m['city']?.toString() ?? '',
          ilce: m['ilce']?.toString() ?? '',
          note: m['note']?.toString() ?? '',
          userEmail: email,
          createdAt: DateTime.tryParse(m['created_at']?.toString() ?? ''),
        ),
      );
    }

    Map<String, String> names = const {};
    if (emails.isNotEmpty) {
      try {
        names = await loadUserDisplayNamesByEmail(emails);
      } catch (_) {
        names = const {};
      }
    }

    final items = [
      for (final item in parsed)
        HaritaSonBildirilenYer(
          id: item.id,
          name: item.name,
          city: item.city,
          ilce: item.ilce,
          note: item.note,
          userEmail: item.userEmail,
          reporterName: names[item.userEmail] ?? '',
          createdAt: item.createdAt,
        ),
    ];

    return HaritaSonBildirilenResult(
      items: items,
      totalCount: total > 0 ? total : items.length,
    );
  } catch (_) {
    return const HaritaSonBildirilenResult(items: [], totalCount: 0);
  }
}
