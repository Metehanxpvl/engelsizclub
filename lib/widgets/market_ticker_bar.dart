import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../services/market_rates_service.dart';

final _kMarketPriceFmt = NumberFormat('#,##0.00', 'tr_TR');
final _kMarketPctFmt = NumberFormat('+0.00;-0.00', 'tr_TR');

/// AppBar altı ince döviz / altın bandı (~32px). Sağ→sol sürekli marquee.
/// İlk boyamada asla boş değildir (yerleşik yedek / önbellek).
class MarketTickerBar extends StatefulWidget {
  const MarketTickerBar({super.key});

  static const double height = 32;

  @override
  State<MarketTickerBar> createState() => _MarketTickerBarState();
}

class _MarketTickerBarState extends State<MarketTickerBar> {
  static const _copies = 4;
  static const _tickMs = 30;

  /// Senkron yerleşik yedek — SharedPreferences gelene kadar boş şerit yok.
  List<MarketRateItem> _items =
      List<MarketRateItem>.from(MarketRatesService.builtInFallback);

  final ScrollController _controller = ScrollController();
  final GlobalKey _segmentKey = GlobalKey();
  Timer? _timer;
  bool _paused = false;
  double _loopWidth = 0;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(
      const Duration(milliseconds: _tickMs),
      (_) => _onTick(),
    );
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    // 1) Önbellek / yerleşik (ağ yok) — hızlı güncelle.
    try {
      final snap = await MarketRatesService.instance.load();
      if (!mounted) return;
      if (!snap.isEmpty) {
        setState(() => _items = snap.items);
        WidgetsBinding.instance.addPostFrameCallback((_) => _measureLoop());
      }
    } catch (_) {
      // Yerleşik yedek zaten ekranda; kaydırmaya devam.
    }

    // 2) Canlı yenileme — hata olursa mevcut veri kalsın.
    try {
      final fresh =
          await MarketRatesService.instance.load(forceRefresh: true);
      if (!mounted) return;
      if (!fresh.isEmpty) {
        setState(() => _items = fresh.items);
        WidgetsBinding.instance.addPostFrameCallback((_) => _measureLoop());
      }
    } catch (_) {
      // Mevcut (yedek/önbellek) veri ve marquee aynen devam eder.
    }
  }

  void _measureLoop() {
    if (!mounted) return;
    final box = _segmentKey.currentContext?.findRenderObject() as RenderBox?;
    if (box == null || !box.hasSize) return;
    final w = box.size.width;
    if (w <= 0) return;
    final changed = (w - _loopWidth).abs() > 0.5;
    _loopWidth = w;
    if (!_controller.hasClients) return;
    if (changed || _controller.offset < w * 0.25) {
      _controller.jumpTo(w);
    }
  }

  void _onTick() {
    if (!mounted ||
        _paused ||
        !_controller.hasClients ||
        _items.isEmpty ||
        _loopWidth <= 0) {
      return;
    }
    final loop = _loopWidth;
    var next = _controller.offset + 1.0;
    final maxKeep = loop * (_copies - 1);
    final minKeep = loop * 0.5;
    while (next >= maxKeep) {
      next -= loop;
    }
    while (next < minKeep) {
      next += loop;
    }
    _controller.jumpTo(next);
  }

  void _pause() => _paused = true;

  void _resume() => _paused = false;

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  Widget _buildSegment({
    required List<MarketRateItem> items,
    Key? key,
  }) {
    return KeyedSubtree(
      key: key,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                child: Text(
                  '|',
                  style: TextStyle(
                    fontSize: 11,
                    color: Colors.grey[400],
                    height: 1.1,
                  ),
                ),
              ),
            _TickerChip(item: items[i]),
          ],
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8),
            child: Text(
              '|',
              style: TextStyle(
                fontSize: 11,
                color: Colors.grey[400],
                height: 1.1,
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final items = _items.isEmpty
        ? MarketRatesService.builtInFallback
        : _items;

    WidgetsBinding.instance.addPostFrameCallback((_) => _measureLoop());

    return ColoredBox(
      color: const Color(0xFFF7F8F7),
      child: SizedBox(
        height: MarketTickerBar.height,
        child: Listener(
          onPointerDown: (_) => _pause(),
          onPointerUp: (_) => _resume(),
          onPointerCancel: (_) => _resume(),
          child: NotificationListener<ScrollNotification>(
            onNotification: (n) {
              if (n is ScrollStartNotification && n.dragDetails != null) {
                _pause();
              } else if (n is ScrollEndNotification) {
                _resume();
              }
              return false;
            },
            child: SingleChildScrollView(
              controller: _controller,
              scrollDirection: Axis.horizontal,
              physics: const BouncingScrollPhysics(),
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  for (var i = 0; i < _copies; i++)
                    _buildSegment(
                      items: items,
                      key: i == 0
                          ? _segmentKey
                          : ValueKey('ticker-copy-$i'),
                    ),
                ],
              ),
            ),
          ),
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
        ? Colors.grey[700]!
        : (up ? const Color(0xFF1B8A4C) : const Color(0xFFC62828));
    final arrow = change == null ? '' : (up ? '▲' : '▼');
    final changeText = change == null
        ? ''
        : ' $arrow ${_kMarketPctFmt.format(change)}%';

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (item.isGold) ...[
          Icon(
            Icons.monetization_on,
            size: 14,
            color: Colors.amber[700],
          ),
          const SizedBox(width: 4),
        ],
        Text(
          item.label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w500,
            color: Colors.grey[700],
            height: 1.1,
          ),
        ),
        const SizedBox(width: 6),
        Text(
          '₺${_kMarketPriceFmt.format(item.priceTry)}',
          style: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w700,
            color: Colors.black87,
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
