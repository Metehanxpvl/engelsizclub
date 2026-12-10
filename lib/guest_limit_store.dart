import 'package:shared_preferences/shared_preferences.dart';

/// Misafir (guest) freemium limitleri.
class GuestLimitStore {
  GuestLimitStore._();

  static const maxSearches = 2;
  static const timedAccess = Duration(minutes: 2);
  /// Üye olmadan tüm uygulama: duvar saati (ilk başlangıçtan itibaren).
  ///
  /// Önceki sürüm ön planda biriken ms tutuyordu; sayfa yenilemede kalan süre
  /// kaybolabiliyordu. Artık `guest_app_session_start_ms_v1` ile ilk başlangıç
  /// zamanı saklanır — yenilemede kalan süre korunur, 5 dk duvar saati akar.
  static const sessionTimedAccess = Duration(minutes: 5);
  static const sessionExpiredMessage =
      'Misafir süren doldu. Engelsiz Club\'ın tüm özelliklerini kullanmak için '
      'ücretsiz üye ol. Sadece 1 dakika sürer.';
  /// Otizm tarama (M-CHAT) misafir süresi.
  static const mchatTimedAccess = Duration(minutes: 1);
  /// Keşfet: yalnızca sekmede geçirilen gerçek süre (duvar saati değil).
  static const kesfetTimedAccess = Duration(minutes: 5);

  static const _searchCountKey = 'guest_search_count_v1';
  static const _kesfetUsedMsKey = 'guest_kesfet_used_ms_v1';
  /// Eski birikimli ön plan ms (migrasyon için okunur, yazılmaz).
  static const _sessionUsedMsKey = 'guest_app_used_ms_v1';
  /// Duvar saati: misafir oturumunun ilk başladığı an (epoch ms).
  static const _sessionStartKey = 'guest_app_session_start_ms_v1';
  // v2: eski (süresi dolmuş) deneme kayıtlarını sıfırlamak için
  static const _haklarStartKey = 'guest_tab_start_haklar_v2';
  static const _kartlarStartKey = 'guest_tab_start_kartlar_v2';
  static const _mchatStartKey = 'guest_tab_start_mchat_v1';
  static const _dahaStartKey = 'guest_tab_start_daha_fazlasi_v2';
  static const _cviStartKey = 'guest_tab_start_cvi_v2';
  static const _cvi2StartKey = 'guest_tab_start_cvi2_v1';
  static const _legacyKeys = <String>[
    'guest_tab_start_haklar_v1',
    'guest_tab_start_kartlar_v1',
  ];

  static Future<SharedPreferences?> _prefs() async {
    try {
      return await SharedPreferences.getInstance()
          .timeout(const Duration(seconds: 2));
    } catch (_) {
      return null;
    }
  }

  static String _tabKey(String tab) => switch (tab) {
        'haklar' => _haklarStartKey,
        'kartlar' => _kartlarStartKey,
        'mchat' => _mchatStartKey,
        'daha_fazlasi' => _dahaStartKey,
        'cvi' => _cviStartKey,
        'cvi2' => _cvi2StartKey,
        _ => 'guest_tab_start_${tab}_v2',
      };

  static Duration limitFor(String tab) =>
      tab == 'mchat' ? mchatTimedAccess : timedAccess;

  /// Yapılan misafir arama sayısı.
  static Future<int> searchCount() async {
    final prefs = await _prefs();
    if (prefs == null) return 0;
    return prefs.getInt(_searchCountKey) ?? 0;
  }

  /// Yeni arama yapılabilir mi? (0 veya 1 → evet; ≥2 → hayır)
  static Future<bool> canSearch() async {
    return (await searchCount()) < maxSearches;
  }

  /// Aramayı kaydeder; yeni sayacı döner.
  static Future<int> recordSearch() async {
    final prefs = await _prefs();
    if (prefs == null) return 0;
    final next = (prefs.getInt(_searchCountKey) ?? 0) + 1;
    await prefs.setInt(_searchCountKey, next);
    return next;
  }

  /// Haklar / Kartlar / M-CHAT: ilk girişte timestamp yazar.
  /// Süre dolmuşsa false.
  static Future<bool> allowTimedTab(String tab) async {
    final prefs = await _prefs();
    if (prefs == null) return true;
    final key = _tabKey(tab);
    final max = limitFor(tab);
    final raw = prefs.getInt(key);
    final now = DateTime.now().millisecondsSinceEpoch;
    if (raw == null || raw <= 0) {
      await prefs.setInt(key, now);
      return true;
    }
    final start = DateTime.fromMillisecondsSinceEpoch(raw);
    return DateTime.now().difference(start) < max;
  }

  /// Kalan süre (saniye). Timestamp yoksa henüz başlamamış → tam limit.
  static Future<int> remainingTimedSeconds(String tab) async {
    final prefs = await _prefs();
    final max = limitFor(tab);
    if (prefs == null) return max.inSeconds;
    final raw = prefs.getInt(_tabKey(tab));
    if (raw == null || raw <= 0) return max.inSeconds;
    final elapsed =
        DateTime.now().difference(DateTime.fromMillisecondsSinceEpoch(raw));
    final left = max - elapsed;
    return left.isNegative ? 0 : left.inSeconds;
  }

  /// Keşfet’te birikmiş kullanım (ms). Yenileme sonrası korunur.
  static Future<int> kesfetUsedMs() async {
    final prefs = await _prefs();
    if (prefs == null) return 0;
    return prefs.getInt(_kesfetUsedMsKey) ?? 0;
  }

  /// Keşfet kalan süre (ms). Kotası dolmuşsa 0.
  static Future<int> kesfetRemainingMs() async {
    final used = await kesfetUsedMs();
    final left = kesfetTimedAccess.inMilliseconds - used;
    return left < 0 ? 0 : left;
  }

  static Future<bool> kesfetAllowed() async {
    return (await kesfetRemainingMs()) > 0;
  }

  /// Eski birikimli ms → duvar saati başlangıcına migrasyon.
  static Future<int?> _migrateLegacySessionStart(
    SharedPreferences prefs,
  ) async {
    final legacyUsed = prefs.getInt(_sessionUsedMsKey) ?? 0;
    if (legacyUsed <= 0) return null;
    final now = DateTime.now().millisecondsSinceEpoch;
    final capped = legacyUsed.clamp(0, sessionTimedAccess.inMilliseconds);
    final start = now - capped;
    await prefs.setInt(_sessionStartKey, start);
    await prefs.remove(_sessionUsedMsKey);
    return start;
  }

  static Future<int?> sessionStartMs() async {
    final prefs = await _prefs();
    if (prefs == null) return null;
    final raw = prefs.getInt(_sessionStartKey);
    if (raw != null && raw > 0) return raw;
    return _migrateLegacySessionStart(prefs);
  }

  /// Bu tarayıcıda misafir oturumu hiç başladı mı?
  static Future<bool> sessionStarted() async {
    return (await sessionStartMs()) != null;
  }

  /// İlk misafir başlangıcını yazar (zaten varsa dokunmaz).
  static Future<void> markSessionStarted() async {
    final prefs = await _prefs();
    if (prefs == null) return;
    final existing = prefs.getInt(_sessionStartKey);
    if (existing != null && existing > 0) return;
    final migrated = await _migrateLegacySessionStart(prefs);
    if (migrated != null) return;
    await prefs.setInt(
      _sessionStartKey,
      DateTime.now().millisecondsSinceEpoch,
    );
  }

  /// Kalan misafir süresi (ms). Başlamamışsa tam kota.
  static Future<int> sessionRemainingMs() async {
    final start = await sessionStartMs();
    final cap = sessionTimedAccess.inMilliseconds;
    if (start == null) return cap;
    final elapsed = DateTime.now().millisecondsSinceEpoch - start;
    final left = cap - elapsed;
    return left < 0 ? 0 : left;
  }

  static Future<bool> sessionAllowed() async {
    return (await sessionRemainingMs()) > 0;
  }

  /// Eski API uyumu: duvar saatinde birikim yok; kalan süreyi döner.
  /// [ms] yok sayılır — çağıranlar flush etmeye devam edebilir.
  static Future<int> sessionUsedMs() async {
    final left = await sessionRemainingMs();
    return sessionTimedAccess.inMilliseconds - left;
  }

  /// Eski API uyumu: duvar saati modelinde no-op; kalan bilgisini döner.
  static Future<int> addSessionUsedMs(int ms) async {
    // Wall-clock: süre DateTime.now() − start ile hesaplanır.
    // Eski çağrı noktalarını kırmamak için kalan kullanılır.
    if (ms > 0) {
      await markSessionStarted();
    }
    return sessionUsedMs();
  }

  /// Keşfet’te gerçekten geçirilen süreyi ekler; yeni toplam ms döner.
  static Future<int> addKesfetUsedMs(int ms) async {
    if (ms <= 0) return kesfetUsedMs();
    final prefs = await _prefs();
    if (prefs == null) return 0;
    final cap = kesfetTimedAccess.inMilliseconds;
    final next = ((prefs.getInt(_kesfetUsedMsKey) ?? 0) + ms).clamp(0, cap).toInt();
    await prefs.setInt(_kesfetUsedMsKey, next);
    return next;
  }

  /// Yeni misafir oturumu: Haklar/Kartlar/M-CHAT süresini sıfırla.
  /// Keşfet ve uygulama geneli 5 dk kotası sıfırlanmaz.
  static Future<void> resetTimedTabsForGuestSession() async {
    final prefs = await _prefs();
    if (prefs == null) return;
    await prefs.remove(_haklarStartKey);
    await prefs.remove(_kartlarStartKey);
    await prefs.remove(_mchatStartKey);
    await prefs.remove(_dahaStartKey);
    await prefs.remove(_cviStartKey);
    await prefs.remove(_cvi2StartKey);
    for (final k in _legacyKeys) {
      await prefs.remove(k);
    }
  }

  /// Üye girişi sonrası misafir sayaçlarını temizle.
  static Future<void> clearAll() async {
    final prefs = await _prefs();
    if (prefs == null) return;
    await prefs.remove(_searchCountKey);
    await prefs.remove(_kesfetUsedMsKey);
    await prefs.remove(_sessionUsedMsKey);
    await prefs.remove(_sessionStartKey);
    await prefs.remove(_haklarStartKey);
    await prefs.remove(_kartlarStartKey);
    await prefs.remove(_mchatStartKey);
    await prefs.remove(_dahaStartKey);
    await prefs.remove(_cviStartKey);
    await prefs.remove(_cvi2StartKey);
    for (final k in _legacyKeys) {
      await prefs.remove(k);
    }
  }
}
