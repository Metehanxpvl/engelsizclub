import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../services/market_rates_service.dart';

final _kMarketPriceFmt = NumberFormat('#,##0.00', 'tr_TR');
final _kMarketPctFmt = NumberFormat('+0.00;-0.00', 'tr_TR');

/// AppBar altı ince döviz / altın bandı (~32px). Yatay kaydırılabilir.
class MarketTickerBar extends StatefulWidget {
  const MarketTickerBar({super.key});

  static const double height = 32;

  @override
  State<MarketTickerBar> createState() => _MarketTickerBarState();
}

class _MarketTickerBarState extends State<MarketTickerBar> {
  List<MarketRateItem> _items = const [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final snap = await MarketRatesService.instance.load();
      if (!mounted) return;
      setState(() {
        _items = snap.items;
        _loading = false;
      });
      if (snap.fromCache) {
        final fresh =
            await MarketRatesService.instance.load(forceRefresh: true);
        if (!mounted) return;
        if (!fresh.isEmpty) {
          setState(() => _items = fresh.items);
        }
      }
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _items.isEmpty) {
      return const SizedBox(
        height: MarketTickerBar.height,
        child: ColoredBox(color: Color(0xFFF7F8F7)),
      );
    }
    if (_items.isEmpty) {
      return const SizedBox.shrink();
    }

    return ColoredBox(
      color: const Color(0xFFF7F8F7),
      child: SizedBox(
        height: MarketTickerBar.height,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          itemCount: _items.length,
          separatorBuilder: (_, __) => const VerticalDivider(
            width: 16,
            thickness: 1,
            indent: 8,
            endIndent: 8,
            color: Color(0xFFD5DAD6),
          ),
          itemBuilder: (context, index) => _TickerChip(item: _items[index]),
        ),
      ),
    );
  }
}

class _TickerChip extends StatelessWidget {
  const _TickerChip({required this.item});

  final MarketRateItem item;

  @override
  Widget build(BuildContext context) {
    final change = item.changePercent;
    final up = change != null && change >= 0;
    final changeColor = change == null
        ? const Color(0xFF9AA39C)
        : (up ? const Color(0xFF1B8A4C) : const Color(0xFFC62828));
    final arrow = change == null ? '' : (up ? '▲' : '▼');
    final changeText = change == null
        ? ''
        : ' $arrow ${_kMarketPctFmt.format(change)}%';

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (item.isGold) ...[
          const Icon(
            Icons.monetization_on,
            size: 14,
            color: Color(0xFFC9A227),
          ),
          const SizedBox(width: 4),
        ],
        Text(
          item.label,
          style: const TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w500,
            color: Color(0xFF8A938C),
            height: 1.1,
          ),
        ),
        const SizedBox(width: 6),
        Text(
          _kMarketPriceFmt.format(item.priceTry),
          style: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w700,
            color: Color(0xFF1A221C),
            height: 1.1,
          ),
        ),
        if (changeText.isNotEmpty)
          Text(
            changeText,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: changeColor,
              height: 1.1,
            ),
          ),
      ],
    );
  }
}
