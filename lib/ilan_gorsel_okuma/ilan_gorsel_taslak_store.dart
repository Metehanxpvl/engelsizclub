import 'package:supabase_flutter/supabase_flutter.dart';

import '../admin_config.dart';
import '../uzman_kosesi/kurum_is_ilan_store.dart';
import '../utils/async_timeout.dart';
import 'ilan_gorsel_taslak_models.dart';

const _table = 'expert_kurum_gorsel_taslaklari';

bool _ready() {
  try {
    return Supabase.instance.isInitialized;
  } catch (_) {
    return false;
  }
}

bool _missing(Object e) {
  final msg = e.toString().toLowerCase();
  return msg.contains('pgrst') ||
      msg.contains('schema cache') ||
      msg.contains('does not exist') ||
      (msg.contains('relation') && msg.contains('taslak'));
}

Future<List<KurumGorselTaslak>> loadKurumGorselTaslaklari() async {
  if (!_ready()) return const [];
  final user = Supabase.instance.client.auth.currentUser;
  if (user == null) return const [];
  try {
    final email = (user.email ?? '').trim().toLowerCase();
    final rows = await withNetworkTimeout(
      isAppAdmin(email)
          ? Supabase.instance.client
              .from(_table)
              .select()
              .order('created_at', ascending: false)
          : Supabase.instance.client
              .from(_table)
              .select()
              .eq('owner_id', user.id)
              .order('created_at', ascending: false),
    );
    final raw = rows is List ? rows : const [];
    return [
      for (final e in raw.whereType<Map>())
        KurumGorselTaslak.fromJson(Map<String, dynamic>.from(e)),
    ];
  } catch (e) {
    if (_missing(e)) {
      throw StateError(
        'Taslak tablosu yok. supabase/expert_kurum_gorsel_taslaklari.sql çalıştırın.',
      );
    }
    throw StateError('Taslaklar yüklenemedi.');
  }
}

Future<KurumGorselTaslak> upsertKurumGorselTaslak(KurumGorselTaslak t) async {
  if (!_ready()) throw StateError('Bağlantı yok.');
  final user = Supabase.instance.client.auth.currentUser;
  final email = (user?.email ?? '').trim().toLowerCase();
  if (user == null || email.isEmpty) {
    throw StateError('Giriş yapın.');
  }
  try {
    final payload = t.toPayload(ownerId: user.id, ownerEmail: email)
      ..remove('id');
    final Future<dynamic> req;
    if (t.id > 0) {
      req = Supabase.instance.client
          .from(_table)
          .update(payload)
          .eq('id', t.id)
          .select();
    } else {
      req = Supabase.instance.client.from(_table).insert(payload).select();
    }
    final rows = await withNetworkTimeout(req);
    final raw = rows is List ? rows : const [];
    if (raw.isEmpty || raw.first is! Map) {
      throw StateError('Taslak kaydedilemedi.');
    }
    return KurumGorselTaslak.fromJson(Map<String, dynamic>.from(raw.first as Map))
        .copyWith(
      hashUyarisi: t.hashUyarisi,
      mukerrerUyarisi: t.mukerrerUyarisi,
    );
  } catch (e) {
    if (e is StateError) rethrow;
    if (_missing(e)) {
      throw StateError(
        'Taslak tablosu yok. supabase/expert_kurum_gorsel_taslaklari.sql çalıştırın.',
      );
    }
    throw StateError('Taslak kaydedilemedi.');
  }
}

Future<void> deleteKurumGorselTaslak(int id) async {
  if (!_ready() || id <= 0) return;
  try {
    await withNetworkTimeout(
      Supabase.instance.client.from(_table).delete().eq('id', id),
    );
  } catch (_) {}
}

Future<bool> kurumGorselHashKayitli(String hash) async {
  final h = hash.trim();
  if (h.isEmpty || !_ready()) return false;
  try {
    final draftRows = await withNetworkTimeout(
      Supabase.instance.client.from(_table).select('id').eq('gorsel_hash', h).limit(1),
    );
    if (draftRows is List && draftRows.isNotEmpty) return true;
  } catch (_) {}
  try {
    final pub = await loadKurumIsIlanlari();
    return pub.any((e) => e.gorselHash == h);
  } catch (_) {
    return false;
  }
}

Future<bool> kurumGorselOlasiMukerrer({
  required String kurum,
  required String pozisyon,
  required String il,
  int? exceptId,
}) async {
  if (kurum.trim().isEmpty || pozisyon.trim().isEmpty || il.trim().isEmpty) {
    return false;
  }
  try {
    final published = await loadKurumIsIlanlari();
    for (final e in published) {
      if (ilanGorselMukerrerAyni(
        kurum: kurum,
        pozisyon: pozisyon,
        il: il,
        otherKurum: e.kurumAdi,
        otherPozisyon: e.arananMeslek,
        otherIl: e.il,
      )) {
        return true;
      }
    }
  } catch (_) {}
  try {
    final drafts = await loadKurumGorselTaslaklari();
    for (final e in drafts) {
      if (exceptId != null && e.id == exceptId) continue;
      if (ilanGorselMukerrerAyni(
        kurum: kurum,
        pozisyon: pozisyon,
        il: il,
        otherKurum: e.kurumAdi,
        otherPozisyon: e.baslik,
        otherIl: e.il,
      )) {
        return true;
      }
    }
  } catch (_) {}
  return false;
}
