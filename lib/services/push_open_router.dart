/// Push tap payload → ortak alan okuma.
///
/// FCM / yerel bildirim data anahtarları (mevcut gönderimlerle uyumlu):
/// `type`, `id`, `ilan_id`, `duyuru_id`, `post_id`, `kind`, `sohbet_key`,
/// `actor_email`, `owner_id`, `owner_email`, `text`, `body`.
class PushOpenRouter {
  PushOpenRouter._();

  static Map<String, String> normalize(Map<dynamic, dynamic> raw) =>
      raw.map((k, v) => MapEntry('$k', '$v'));

  static String typeOf(Map<String, String> data) =>
      (data['type'] ?? '').trim().toLowerCase();

  /// Geçerli pozitif id; yoksa veya parse edilemezse null.
  static int? parseId(Map<String, String> data) {
    for (final key in const [
      'id',
      'ilan_id',
      'duyuru_id',
      'post_id',
    ]) {
      final raw = (data[key] ?? '').trim();
      if (raw.isEmpty) continue;
      final n = int.tryParse(raw);
      if (n != null && n > 0) return n;
    }
    return null;
  }

  /// Id gerektiren tiplerde geçersiz/eksik id → ana sayfada kal (navigasyon yok).
  static bool requiresPositiveId(String type) {
    if (type == 'duyuru' || type == 'haber') return true;
    if (type == 'ilan' || type == 'ilan_destek') return true;
    if (type.startsWith('forum')) return true;
    return false;
  }
}
