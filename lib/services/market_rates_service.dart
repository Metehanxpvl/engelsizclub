import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Tek bir döviz / altın satırı.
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

/// Döviz / altın bandı.
///
/// Kaynaklar (anahtarsız, web CORS dostu):
/// - FX: `open.er-api.com/v6/latest/USD` (yedek: Frankfurter USD/EUR→TRY)
/// - Altın: `data-asg.goldprice.org/dbXRates/TRY`
///   gram = ons / 31.1035, çeyrek ≈ gram * 1.635
///
/// Ağ hatasında çökmez; mevcut / önbellek / yerleşik yedek gösterilir.
/// `load` asla boş liste dönmez.
class MarketRatesService {
  MarketRatesService._();
  static final MarketRatesService instance = MarketRatesService._();

  static const _cacheKey = 'market_rates_v1';
  static const _timeout = Duration(seconds: 8);
  static const _troyOzGrams = 31.1035;
  static const _ceyrekFactor = 1.635;

  static const _erApiUrl = 'https://open.er-api.com/v6/latest/USD';
  static const _frankfurterUsd =
      'https://api.frankfurter.app/latest?from=USD&to=TRY';
  static const _frankfurterEur =
      'https://api.frankfurter.app/latest?from=EUR&to=TRY';
  static const _goldPriceUrl = 'https://data-asg.goldprice.org/dbXRates/TRY';

  /// İlk boyamada senkron kullanılacak yerleşik yedek (boş şerit olmasın).
  static const List<MarketRateItem> builtInFallback = [
    MarketRateItem(
      id: 'usd',
      label: 'USD',
      priceTry: 51.25,
      isGold: false,
    ),
    MarketRateItem(
      id: 'eur',
      label: 'EUR',
      priceTry: 55.00,
      isGold: false,
    ),
    MarketRateItem(
      id: 'gram_altin',
      label: 'Gram',
      priceTry: 5950.00,
      isGold: true,
    ),
    MarketRateItem(
      id: 'ceyrek_altin',
      label: 'Çeyrek',
      priceTry: 9730.00,
      isGold: true,
    ),
  ];

  MarketRatesSnapshot? _memory;

  static MarketRatesSnapshot fallbackSnapshot() => MarketRatesSnapshot(
        items: List<MarketRateItem>.from(builtInFallback),
        fetchedAt: DateTime.fromMillisecondsSinceEpoch(0),
        fromCache: true,
      );

  /// Asla boş dönmez. Önbellek / bellek / yerleşik yedek → isteğe bağlı canlı.
  Future<MarketRatesSnapshot> load({bool forceRefresh = false}) async {
    if (!forceRefresh && _memory != null && !_memory!.isEmpty) {
      return _memory!;
    }

    final cached = await _readCache();
    if (!forceRefresh) {
      if (cached != null && !cached.isEmpty) {
        _memory = cached;
        return cached;
      }
      final fb = fallbackSnapshot();
      _memory = fb;
      return fb;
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

    if (_memory != null && !_memory!.isEmpty) return _memory!;
    if (cached != null && !cached.isEmpty) {
      _memory = cached;
      return cached;
    }
    final fb = fallbackSnapshot();
    _memory = fb;
    return fb;
  }

  Future<MarketRatesSnapshot> _fetchLive() async {
    double? usd;
    double? eur;
    double? usdChange;
    double? eurChange;

    try {
      final fx = await _fetchOpenErApi();
      usd = fx.usd;
      eur = fx.eur;
    } catch (e) {
      debugPrint('MarketRatesService open.er-api: $e');
    }

    if (usd == null || eur == null) {
      try {
        final fx = await _fetchFrankfurter();
        usd ??= fx.usd;
        eur ??= fx.eur;
      } catch (e) {
        debugPrint('MarketRatesService frankfurter: $e');
      }
    }

    // Değişim: önceki önbelleğe göre (varsa).
    final prev = await _readCache();
    double? prevUsd;
    double? prevEur;
    double? prevGram;
    double? prevCeyrek;
    if (prev != null) {
      for (final it in prev.items) {
        switch (it.id) {
          case 'usd':
            prevUsd = it.priceTry;
          case 'eur':
            prevEur = it.priceTry;
          case 'gram_altin':
            prevGram = it.priceTry;
          case 'ceyrek_altin':
            prevCeyrek = it.priceTry;
        }
      }
    }
    if (usd != null) usdChange = _pct(usd, prevUsd);
    if (eur != null) eurChange = _pct(eur, prevEur);

    double? gram;
    double? ceyrek;
    double? gramChange;
    double? ceyrekChange;
    try {
      final gold = await _fetchGoldPriceOrg();
      gram = gold.gram;
      ceyrek = gold.ceyrek;
      gramChange = _pct(gram, prevGram);
      ceyrekChange = _pct(ceyrek, prevCeyrek);
    } catch (e) {
      debugPrint('MarketRatesService goldprice: $e');
    }

    // Kısmi başarı: eksik alanları mevcut bellek / önbellek / yedekten doldur.
    final base = _memory?.items ?? prev?.items ?? builtInFallback;
    double pick(String id, double? live) {
      if (live != null && live > 0) return live;
      for (final it in base) {
        if (it.id == id && it.priceTry > 0) return it.priceTry;
      }
      for (final it in builtInFallback) {
        if (it.id == id) return it.priceTry;
      }
      return 0;
    }

    final items = <MarketRateItem>[
      MarketRateItem(
        id: 'usd',
        label: 'USD',
        priceTry: pick('usd', usd),
        isGold: false,
        changePercent: usdChange,
      ),
      MarketRateItem(
        id: 'eur',
        label: 'EUR',
        priceTry: pick('eur', eur),
        isGold: false,
        changePercent: eurChange,
      ),
      MarketRateItem(
        id: 'gram_altin',
        label: 'Gram',
        priceTry: pick('gram_altin', gram),
        isGold: true,
        changePercent: gramChange,
      ),
      MarketRateItem(
        id: 'ceyrek_altin',
        label: 'Çeyrek',
        priceTry: pick('ceyrek_altin', ceyrek),
        isGold: true,
        changePercent: ceyrekChange,
      ),
    ].where((e) => e.priceTry > 0).toList();

    if (items.isEmpty) {
      throw StateError('Market rates incomplete');
    }

    return MarketRatesSnapshot(
      items: items,
      fetchedAt: DateTime.now(),
      fromCache: false,
    );
  }

  Future<({double usd, double eur})> _fetchOpenErApi() async {
    final res = await http
        .get(
          Uri.parse(_erApiUrl),
          headers: const {'Accept': 'application/json'},
        )
        .timeout(_timeout);
    if (res.statusCode != 200) {
      throw StateError('open.er-api ${res.statusCode}');
    }
    final map = jsonDecode(res.body) as Map<String, dynamic>;
    if (map['result'] != 'success') {
      throw StateError('open.er-api result=${map['result']}');
    }
    final rates = map['rates'] as Map<String, dynamic>?;
    final usdTry = (rates?['TRY'] as num?)?.toDouble();
    final eurPerUsd = (rates?['EUR'] as num?)?.toDouble();
    if (usdTry == null || usdTry <= 0) {
      throw StateError('open.er-api TRY missing');
    }
    if (eurPerUsd == null || eurPerUsd <= 0) {
      throw StateError('open.er-api EUR missing');
    }
    final eurTry = usdTry / eurPerUsd;
    return (usd: usdTry, eur: eurTry);
  }

  Future<({double usd, double eur})> _fetchFrankfurter() async {
    final results = await Future.wait([
      http
          .get(
            Uri.parse(_frankfurterUsd),
            headers: const {'Accept': 'application/json'},
          )
          .timeout(_timeout),
      http
          .get(
            Uri.parse(_frankfurterEur),
            headers: const {'Accept': 'application/json'},
          )
          .timeout(_timeout),
    ]);
    final usdRes = results[0];
    final eurRes = results[1];
    if (usdRes.statusCode != 200 || eurRes.statusCode != 200) {
      throw StateError(
        'frankfurter ${usdRes.statusCode}/${eurRes.statusCode}',
      );
    }
    final usdMap = jsonDecode(usdRes.body) as Map<String, dynamic>;
    final eurMap = jsonDecode(eurRes.body) as Map<String, dynamic>;
    final usd =
        ((usdMap['rates'] as Map<String, dynamic>?)?['TRY'] as num?)
            ?.toDouble();
    final eur =
        ((eurMap['rates'] as Map<String, dynamic>?)?['TRY'] as num?)
            ?.toDouble();
    if (usd == null || usd <= 0 || eur == null || eur <= 0) {
      throw StateError('frankfurter TRY missing');
    }
    return (usd: usd, eur: eur);
  }

  /// goldprice.org: XAU ons fiyatı (TRY). gram = ons/31.1035, çeyrek ≈ gram*1.635
  Future<({double gram, double ceyrek})> _fetchGoldPriceOrg() async {
    final res = await http
        .get(
          Uri.parse(_goldPriceUrl),
          headers: const {
            'Accept': 'application/json',
          },
        )
        .timeout(_timeout);
    if (res.statusCode != 200) {
      throw StateError('goldprice ${res.statusCode}');
    }
    final map = jsonDecode(res.body) as Map<String, dynamic>;
    final items = map['items'] as List<dynamic>?;
    if (items == null || items.isEmpty) {
      throw StateError('goldprice items empty');
    }
    final first = items.first;
    if (first is! Map) {
      throw StateError('goldprice item shape');
    }
    final row = Map<String, dynamic>.from(first);
    final xau = (row['xauPrice'] as num?)?.toDouble();
    if (xau == null || xau <= 0) {
      throw StateError('goldprice xauPrice missing');
    }
    final gram = xau / _troyOzGrams;
    final ceyrek = gram * _ceyrekFactor;
    return (gram: gram, ceyrek: ceyrek);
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
