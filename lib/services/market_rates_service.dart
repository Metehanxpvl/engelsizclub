import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Kaynak seçimi (anahtar yok):
/// - Dolar / Euro: Frankfurter ECB (`api.frankfurter.app`) — ücretsiz, API key yok.
/// - Gram / Çeyrek altın: Truncgil v4 public JSON (`finans.truncgil.com/v4/today.json`)
///   — ücretsiz, API key yok; Türkiye piyasa fiyatı + günlük değişim.
/// - Altın Truncgil düşerse yedek: gold-api.com XAU (USD/ons) × USDTRY → gram;
///   çeyrek ≈ 1.75 g × 22/24 ayar. Değişim önceki önbellekten hesaplanır.
class MarketRateItem {
  const MarketRateItem({
    required this.id,
    required this.label,
    required this.priceTry,
    required this.isGold,
    this.changePercent,
  });

  final String id;
  final String label;
  final double priceTry;
  final bool isGold;
  final double? changePercent;

  Map<String, dynamic> toJson() => {
        'id': id,
        'label': label,
        'priceTry': priceTry,
        'isGold': isGold,
        'changePercent': changePercent,
      };

  factory MarketRateItem.fromJson(Map<String, dynamic> json) {
    return MarketRateItem(
      id: json['id'] as String? ?? '',
      label: json['label'] as String? ?? '',
      priceTry: (json['priceTry'] as num?)?.toDouble() ?? 0,
      isGold: json['isGold'] as bool? ?? false,
      changePercent: (json['changePercent'] as num?)?.toDouble(),
    );
  }
}

class MarketRatesSnapshot {
  const MarketRatesSnapshot({
    required this.items,
    required this.fetchedAt,
    required this.fromCache,
  });

  final List<MarketRateItem> items;
  final DateTime fetchedAt;
  final bool fromCache;

  bool get isEmpty => items.isEmpty;
}

/// Döviz / altın bandı — ağ hatasında çökmez; son başarılı sonucu önbellekten gösterir.
class MarketRatesService {
  MarketRatesService._();
  static final MarketRatesService instance = MarketRatesService._();

  static const _cacheKey = 'market_rates_v1';
  static const _timeout = Duration(seconds: 8);
  static const _troyOzGrams = 31.1034768;
  /// Türkiye çeyrek: ~1.75 g 22 ayar → saf altın eşdeğeri.
  static const _ceyrekGrams22k = 1.75;
  static const _ayar22 = 22 / 24;

  static const _frankfurterBase = 'https://api.frankfurter.app';
  static const _truncgilUrl = 'https://finans.truncgil.com/v4/today.json';
  static const _goldApiUrl = 'https://api.gold-api.com/price/XAU';

  MarketRatesSnapshot? _memory;

  Future<MarketRatesSnapshot> load({bool forceRefresh = false}) async {
    if (!forceRefresh && _memory != null && !_memory!.isEmpty) {
      return _memory!;
    }

    final cached = await _readCache();
    if (!forceRefresh && cached != null && !cached.isEmpty) {
      _memory = cached;
      return cached;
    }

    try {
      final fresh = await _fetchLive();
      if (!fresh.isEmpty) {
        _memory = fresh;
        await _writeCache(fresh);
        return fresh;
      }
    } catch (e, st) {
      debugPrint('MarketRatesService fetch: $e\n$st');
    }

    if (cached != null && !cached.isEmpty) {
      _memory = cached;
      return cached;
    }
    if (_memory != null && !_memory!.isEmpty) return _memory!;
    return MarketRatesSnapshot(
      items: const [],
      fetchedAt: DateTime.now(),
      fromCache: true,
    );
  }

  Future<MarketRatesSnapshot> _fetchLive() async {
    final fx = await _fetchFrankfurterPair();

    double? gram;
    double? ceyrek;
    double? gramChange;
    double? ceyrekChange;
    try {
      final trunc = await _fetchTruncgilGold();
      gram = trunc.gram;
      ceyrek = trunc.ceyrek;
      gramChange = trunc.gramChange;
      ceyrekChange = trunc.ceyrekChange;
    } catch (e) {
      debugPrint('MarketRatesService truncgil: $e');
    }
    if (gram == null && ceyrek == null) {
      final fallback = await _fetchGoldApiFallback(usdTry: fx.usd);
      gram = fallback.gram;
      ceyrek = fallback.ceyrek;
      gramChange = fallback.gramChange;
      ceyrekChange = fallback.ceyrekChange;
    }

    final items = <MarketRateItem>[
      MarketRateItem(
        id: 'usd',
        label: 'Dolar',
        priceTry: fx.usd,
        isGold: false,
        changePercent: fx.usdChange,
      ),
      MarketRateItem(
        id: 'eur',
        label: 'Euro',
        priceTry: fx.eur,
        isGold: false,
        changePercent: fx.eurChange,
      ),
      if (gram != null)
        MarketRateItem(
          id: 'gram_altin',
          label: 'Gram Altın',
          priceTry: gram,
          isGold: true,
          changePercent: gramChange,
        ),
      if (ceyrek != null)
        MarketRateItem(
          id: 'ceyrek_altin',
          label: 'Çeyrek Altın',
          priceTry: ceyrek,
          isGold: true,
          changePercent: ceyrekChange,
        ),
    ];

    if (items.length < 2) {
      throw StateError('Market rates incomplete');
    }

    return MarketRatesSnapshot(
      items: items,
      fetchedAt: DateTime.now(),
      fromCache: false,
    );
  }

  Future<({double usd, double eur, double? usdChange, double? eurChange})>
      _fetchFrankfurterPair() async {
    final latest = await Future.wait([
      _frankfurter('USD'),
      _frankfurter('EUR'),
    ]);
    final latestUsd = latest[0];
    final latestEur = latest[1];
    final date = latestUsd.date;

    double? usdPrev;
    double? eurPrev;
    for (var i = 1; i <= 7; i++) {
      final prevDay = date.subtract(Duration(days: i));
      try {
        final prev = await Future.wait([
          _frankfurter('USD', on: prevDay),
          _frankfurter('EUR', on: prevDay),
        ]);
        if (prev[0].date.isBefore(date)) {
          usdPrev = prev[0].rate;
          eurPrev = prev[1].rate;
          break;
        }
      } catch (_) {
        // önceki iş günü bulunamazsa değişim boş kalır
      }
    }

    return (
      usd: latestUsd.rate,
      eur: latestEur.rate,
      usdChange: _pct(latestUsd.rate, usdPrev),
      eurChange: _pct(latestEur.rate, eurPrev),
    );
  }

  Future<({double rate, DateTime date})> _frankfurter(
    String from, {
    DateTime? on,
  }) async {
    final path = on == null
        ? 'latest'
        : '${on.year.toString().padLeft(4, '0')}-'
            '${on.month.toString().padLeft(2, '0')}-'
            '${on.day.toString().padLeft(2, '0')}';
    final uri = Uri.parse('$_frankfurterBase/$path?from=$from&to=TRY');
    final res = await http.get(uri).timeout(_timeout);
    if (res.statusCode != 200) {
      throw StateError('Frankfurter ${res.statusCode}');
    }
    final map = jsonDecode(res.body) as Map<String, dynamic>;
    final rates = map['rates'] as Map<String, dynamic>?;
    final rate = (rates?['TRY'] as num?)?.toDouble();
    if (rate == null || rate <= 0) {
      throw StateError('Frankfurter TRY missing');
    }
    final dateStr = map['date'] as String? ?? '';
    final date = DateTime.tryParse(dateStr) ?? DateTime.now();
    return (rate: rate, date: date);
  }

  Future<
      ({
        double? gram,
        double? ceyrek,
        double? gramChange,
        double? ceyrekChange,
      })> _fetchTruncgilGold() async {
    final res = await http
        .get(
          Uri.parse(_truncgilUrl),
          headers: const {
            'Accept': 'application/json',
            'User-Agent': 'EngelsizClub/1.0',
          },
        )
        .timeout(_timeout);
    if (res.statusCode != 200) {
      throw StateError('Truncgil ${res.statusCode}');
    }
    final map = jsonDecode(res.body) as Map<String, dynamic>;
    final gra = map['GRA'] as Map<String, dynamic>?;
    final cey = map['CEYREKALTIN'] as Map<String, dynamic>?;

    double? pickPrice(Map<String, dynamic>? m) {
      if (m == null) return null;
      final selling = (m['Selling'] as num?)?.toDouble();
      if (selling != null && selling > 0) return selling;
      final buying = (m['Buying'] as num?)?.toDouble();
      if (buying != null && buying > 0) return buying;
      return null;
    }

    double? pickChange(Map<String, dynamic>? m) {
      if (m == null) return null;
      return (m['Change'] as num?)?.toDouble();
    }

    return (
      gram: pickPrice(gra),
      ceyrek: pickPrice(cey),
      gramChange: pickChange(gra),
      ceyrekChange: pickChange(cey),
    );
  }

  Future<
      ({
        double? gram,
        double? ceyrek,
        double? gramChange,
        double? ceyrekChange,
      })> _fetchGoldApiFallback({required double usdTry}) async {
    final res = await http.get(Uri.parse(_goldApiUrl)).timeout(_timeout);
    if (res.statusCode != 200) {
      throw StateError('gold-api ${res.statusCode}');
    }
    final map = jsonDecode(res.body) as Map<String, dynamic>;
    final xauUsd = (map['price'] as num?)?.toDouble();
    if (xauUsd == null || xauUsd <= 0 || usdTry <= 0) {
      return (
        gram: null,
        ceyrek: null,
        gramChange: null,
        ceyrekChange: null,
      );
    }
    final gram = (xauUsd / _troyOzGrams) * usdTry;
    final ceyrek = gram * _ceyrekGrams22k * _ayar22;

    final prev = await _readCache();
    double? prevGram;
    double? prevCeyrek;
    if (prev != null) {
      for (final it in prev.items) {
        if (it.id == 'gram_altin') prevGram = it.priceTry;
        if (it.id == 'ceyrek_altin') prevCeyrek = it.priceTry;
      }
    }

    return (
      gram: gram,
      ceyrek: ceyrek,
      gramChange: _pct(gram, prevGram),
      ceyrekChange: _pct(ceyrek, prevCeyrek),
    );
  }

  static double? _pct(double current, double? previous) {
    if (previous == null || previous == 0) return null;
    return ((current - previous) / previous) * 100;
  }

  Future<MarketRatesSnapshot?> _readCache() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_cacheKey);
      if (raw == null || raw.isEmpty) return null;
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final items = (map['items'] as List<dynamic>? ?? [])
          .whereType<Map>()
          .map((e) => MarketRateItem.fromJson(Map<String, dynamic>.from(e)))
          .where((e) => e.id.isNotEmpty && e.priceTry > 0)
          .toList();
      if (items.isEmpty) return null;
      final fetchedAt = DateTime.tryParse(map['fetchedAt'] as String? ?? '') ??
          DateTime.fromMillisecondsSinceEpoch(0);
      return MarketRatesSnapshot(
        items: items,
        fetchedAt: fetchedAt,
        fromCache: true,
      );
    } catch (e) {
      debugPrint('MarketRatesService cache read: $e');
      return null;
    }
  }

  Future<void> _writeCache(MarketRatesSnapshot snap) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(
        _cacheKey,
        jsonEncode({
          'fetchedAt': snap.fetchedAt.toIso8601String(),
          'items': snap.items.map((e) => e.toJson()).toList(),
        }),
      );
    } catch (e) {
      debugPrint('MarketRatesService cache write: $e');
    }
  }
}
