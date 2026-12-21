import 'package:flutter_test/flutter_test.dart';
import 'package:engelsizclub/services/market_rates_service.dart';

void main() {
  final now = DateTime.utc(2026, 12, 21, 9);
  Map<String, Object?> item(
    String id,
    Object? price, {
    Object? change,
    Duration age = Duration.zero,
  }) => {
    'id': id,
    'price': price,
    'change': change,
    'at': now.subtract(age).toIso8601String(),
  };

  test('kalemleri sabit sırayla ve günlük değişimle çözer', () {
    final items = MarketRatesService.parseItems([
      item('ceyrek_altin', 10007, change: -0.98),
      item('usd', 51.4463, change: 0.05),
    ], now: now);
    expect(items.map((e) => e.id), ['usd', 'ceyrek_altin']);
    expect(items.last.priceTry, 10007);
    expect(items.last.changePercent, -0.98);
    expect(items.last.isGold, isTrue);
  });

  test('24 saatten eski, bozuk ve bilinmeyen kalem gösterilmez', () {
    final items = MarketRatesService.parseItems([
      item('usd', 51.4),
      item('gram_altin', 6046, age: const Duration(hours: 25)),
      item('eur', 0),
      item('ceyrek_altin', null),
      item('gumus', 70),
      'bozuk',
    ], now: now);
    expect(items.map((e) => e.id), ['usd']);
    expect(items.single.changePercent, isNull);
  });

  test('veri yoksa sabit fiyat yerine boş liste döner', () {
    expect(MarketRatesService.parseItems(null, now: now), isEmpty);
    expect(MarketRatesService.parseItems(const [], now: now), isEmpty);
  });
}
