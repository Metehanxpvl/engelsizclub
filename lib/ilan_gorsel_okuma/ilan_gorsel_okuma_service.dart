import 'dart:convert';

import 'package:supabase_flutter/supabase_flutter.dart';

import '../admin_config.dart';
import 'ilan_gorsel_okuma_flag.dart';
import 'ilan_gorsel_okuma_match.dart';
import 'ilan_gorsel_okuma_models.dart';

const kIlanGorselOkunamadi =
    'Görsel okunamadı, bilgileri elle girebilirsiniz';

class IlanGorselOkumaException implements Exception {
  IlanGorselOkumaException([this.message = kIlanGorselOkunamadi]);
  final String message;
  @override
  String toString() => message;
}

String _hataMetni(Object e) {
  if (e is IlanGorselOkumaException) return e.message;
  if (e is FunctionException) {
    if (e.status == 404) {
      return 'Okuma fonksiyonu yüklü değil. ilan-gorsel-oku fonksiyonunu deploy edin.';
    }
    final details = e.details;
    if (details is Map) {
      final err = details['error'];
      if (err is Map) {
        final m = err['message']?.toString().trim() ?? '';
        if (m.isNotEmpty) return m;
      }
      final s = details['error']?.toString().trim() ?? '';
      if (s.isNotEmpty) return s;
    }
    if (details is String && details.trim().isNotEmpty) {
      try {
        final decoded = jsonDecode(details);
        if (decoded is Map && decoded['error'] != null) {
          final err = decoded['error'];
          if (err is Map) {
            final m = err['message']?.toString().trim() ?? '';
            if (m.isNotEmpty) return m;
          }
          final s = err.toString().trim();
          if (s.isNotEmpty) return s;
        }
      } catch (_) {}
    }
  }
  return kIlanGorselOkunamadi;
}

/// Görseli sunucuda indirip Gemini’ye gönderir. İstemcide API anahtarı yok.
Future<IlanGorselOkumaSonuc> okuIlanGorseli({
  required String imageUrl,
  String kaynak = '',
  String kaynakLinki = '',
}) async {
  if (!kIlanGorselOkumaAktif) {
    throw IlanGorselOkumaException(kIlanGorselOkunamadi);
  }
  final user = Supabase.instance.client.auth.currentUser;
  final email = (user?.email ?? '').trim().toLowerCase();
  if (user == null || !isAppAdmin(email)) {
    throw IlanGorselOkumaException('Yalnızca admin görsel okuyabilir.');
  }
  final url = imageUrl.trim();
  if (url.isEmpty || !url.startsWith('http')) {
    throw IlanGorselOkumaException('Görsel URL gerekli.');
  }

  try {
    final res = await Supabase.instance.client.functions.invoke(
      'ilan-gorsel-oku',
      body: {'imageUrl': url},
    );
    if (res.status == 404) {
      throw IlanGorselOkumaException(
        'Okuma fonksiyonu yüklü değil. ilan-gorsel-oku fonksiyonunu deploy edin.',
      );
    }
    if (res.status < 200 || res.status >= 300 || res.data == null) {
      final map = res.data is Map ? Map<String, dynamic>.from(res.data as Map) : null;
      final err = map?['error']?.toString().trim();
      throw IlanGorselOkumaException(
        (err != null && err.isNotEmpty) ? err : kIlanGorselOkunamadi,
      );
    }
    final fields = ilanGorselGeminiAlanlari(res.data);
    if (fields == null) {
      throw IlanGorselOkumaException(
        'Model yanıtı JSON değil. Görseli tekrar deneyin veya alanları elle girin.',
      );
    }
    final parsed = IlanGorselOkumaSonuc.fromJson(fields, gorselUrl: url);
    return ilanGorselEsleListeler(
      IlanGorselOkumaSonuc(
        baslik: parsed.baslik,
        kurum: parsed.kurum,
        il: parsed.il,
        ilce: parsed.ilce,
        meslek: parsed.meslek,
        calismaSekli: parsed.calismaSekli,
        basvuruYontemi: parsed.basvuruYontemi,
        telefon: parsed.telefon,
        eposta: parsed.eposta,
        sonBasvuruTarihi: parsed.sonBasvuruTarihi,
        aciklama: parsed.aciklama,
        kaynak: kaynak.trim().isNotEmpty ? kaynak.trim() : parsed.kaynak,
        kaynakLinki: kaynakLinki.trim().isNotEmpty
            ? kaynakLinki.trim()
            : parsed.kaynakLinki,
        gorselUrl: url,
        okunamayanAlanlar: parsed.okunamayanAlanlar,
      ),
    );
  } on IlanGorselOkumaException {
    rethrow;
  } catch (e) {
    throw IlanGorselOkumaException(_hataMetni(e));
  }
}
