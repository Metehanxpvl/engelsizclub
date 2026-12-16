import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:intl/intl.dart';

import '../services/market_rates_service.dart';

final _kMarketPriceFmt = NumberFormat('#,##0.00', 'tr_TR');
final _kMarketPctFmt = NumberFormat('+0.00;-0.00', 'tr_TR');

/// AppBar altı ince döviz / altın bandı (~32px). Sağ→sol sürekli marquee.
class MarketTickerBar extends StatefulWidget {
  const MarketTickerBar({super.key});

  static const double height = 32;

  @override
  State<MarketTickerBar> createState() => _MarketTickerBarState();
}

class _MarketTickerBarState extends State<MarketTickerBar>
    with SingleTickerProviderStateMixin {
  static const _pixelsPerSecond = 36.0;
  static const _copies = 4;

  List<MarketRateItem> _items = const [];

  final ScrollController _controller = ScrollController();
  final GlobalKey _segmentKey = GlobalKey();
  late final Ticker _ticker;
  Duration _lastTick = Duration.zero;
  bool _paused = false;
  double _loopWidth = 0;

  @override
  void initState() {
    super.initState();
    _ticker = createTicker(_onTick)..start();
    _load();
  }

  Future<void> _load() async {
    try {
      final snap = await MarketRatesService.instance.load();
      if (!mounted) return;
      setState(() => _items = snap.items);
      WidgetsBinding.instance.addPostFrameCallback((_) => _measureLoop());
      if (snap.fromCache) {
        final fresh =
            await MarketRatesService.instance.load(forceRefresh: true);
        if (!mounted) return;
        if (!fresh.isEmpty) {
          setState(() => _items = fresh.items);
          WidgetsBinding.instance.addPostFrameCallback((_) => _measureLoop());
        }
      }
    } catch (_) {
      // Şerit yerinde kalır; önbellek/boş satır gösterilir.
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

  void _onTick(Duration elapsed) {
    if (!mounted ||
        _paused ||
        !_controller.hasClients ||
        _items.isEmpty ||
        _loopWidth <= 0) {
      _lastTick = elapsed;
      return;
    }
    if (_lastTick == Duration.zero) {
      _lastTick = elapsed;
      return;
    }
    final dt = (elapsed - _lastTick).inMicroseconds / 1e6;
    _lastTick = elapsed;
    if (dt <= 0 || dt > 0.1) return;

    final loop = _loopWidth;
    var next = _controller.offset + _pixelsPerSecond * dt;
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

  void _pause() {
    _paused = true;
  }

  void _resume() {
    _paused = false;
    _lastTick = Duration.zero;
  }

  @override
  void dispose() {
    _ticker.dispose();
    _controller.dispose();
    super.dispose();
  }

  Widget _buildSegment({Key? key}) {
    return KeyedSubtree(
      key: key,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < _items.length; i++) ...[
            if (i > 0)
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 8),
                child: Text(
                  '|',
                  style: TextStyle(
                    fontSize: 11,
                    color: Color(0xFFD5DAD6),
                    height: 1.1,
                  ),
                ),
              ),
            _TickerChip(item: _items[i]),
          ],
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 8),
            child: Text(
              '|',
              style: TextStyle(
                fontSize: 11,
                color: Color(0xFFD5DAD6),
                height: 1.1,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _shell({required Widget child}) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: Color(0xFFF7F8F7),
        border: Border(
          bottom: BorderSide(color: Color(0xFFD5DAD6), width: 1),
        ),
      ),
      child: SizedBox(
        height: MarketTickerBar.height,
        child: child,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_items.isEmpty) {
      // Yüklenirken veya önbellek yokken şerit kaybolmasın.
      return _shell(child: const SizedBox.expand());
    }

    WidgetsBinding.instance.addPostFrameCallback((_) => _measureLoop());

    return _shell(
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
                    key: i == 0
                        ? _segmentKey
                        : ValueKey('ticker-copy-$i'),
                  ),
              ],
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
          '₺${_kMarketPriceFmt.format(item.priceTry)}',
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
