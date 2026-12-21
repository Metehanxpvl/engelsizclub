import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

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

  /// Kaynağın verdiği günlük değişim (%); yoksa null.
  final double? changePercent;
}

/// Döviz / altın bandı.
///
/// Fiyatlar Supabase `market_rates` tablosundan okunur; tabloyu 15 dakikada bir
/// `market-rates` Edge Function'ı doldurur (kaynak değişikliği uygulama
/// güncellemesi gerektirmez).
///
/// Sabit / tahmini fiyat YOKTUR: verisi gelmeyen veya [maxAge]'den eski kalem
/// listeye girmez, liste boş dönebilir.
class MarketRatesService {
  MarketRatesService._();
  static final MarketRatesService instance = MarketRatesService._();

  // v1 önbelleğinde sabit yedek fiyatlar olabildiği için okunmaz.
  static const _cacheKey = 'market_rates_v2';
  static const _timeout = Duration(seconds: 8);
  static const maxAge = Duration(hours: 24);

  static const _meta = <String, ({String label, bool isGold})>{
    'usd': (label: 'USD', isGold: false),
    'eur': (label: 'EUR', isGold: false),
    'gram_altin': (label: 'Gram', isGold: true),
    'ceyrek_altin': (label: 'Çeyrek', isGold: true),
  };

  /// Cihazdaki son gerçek fiyatlar (ağ yok).
  Future<List<MarketRateItem>> loadCached() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_cacheKey);
      if (raw == null || raw.isEmpty) return const [];
      return parseItems(jsonDecode(raw));
    } catch (e) {
      debugPrint('MarketRatesService cache read: $e');
      return const [];
    }
  }

  /// Supabase'den güncel fiyatlar; hata olursa önbellek.
  Future<List<MarketRateItem>> refresh() async {
    try {
      final row = await Supabase.instance.client
          .from('market_rates')
          .select('items')
          .eq('id', 1)
          .maybeSingle()
          .timeout(_timeout);
      final items = parseItems(row?['items']);
      if (items.isNotEmpty) {
        await _writeCache(row!['items']);
        return items;
      }
    } catch (e) {
      debugPrint('MarketRatesService fetch: $e');
    }
    return loadCached();
  }

  /// Sunucudaki `items` dizisini sabit sırayla çözer; bozuk ve eski kalemi atlar.
  @visibleForTesting
  static List<MarketRateItem> parseItems(Object? raw, {DateTime? now}) {
    if (raw is! List) return const [];
    final reference = now ?? DateTime.now();
    final byId = <String, MarketRateItem>{};
    for (final entry in raw) {
      if (entry is! Map) continue;
      final id = entry['id'];
      final meta = _meta[id];
      final price = entry['price'];
      final change = entry['change'];
      final at = DateTime.tryParse('${entry['at']}');
      if (id is! String || meta == null || at == null) continue;
      if (price is! num || price <= 0) continue;
      if (reference.difference(at) > maxAge) continue;
      byId[id] = MarketRateItem(
        id: id,
        label: meta.label,
        priceTry: price.toDouble(),
        isGold: meta.isGold,
        changePercent: change is num ? change.toDouble() : null,
      );
    }
    return [
      for (final id in _meta.keys)
        if (byId[id] != null) byId[id]!,
    ];
  }

  Future<void> _writeCache(Object? items) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_cacheKey, jsonEncode(items));
    } catch (e) {
      debugPrint('MarketRatesService cache write: $e');
    }
  }
}
