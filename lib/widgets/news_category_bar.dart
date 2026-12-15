import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../data/duyuru_data.dart';
import '../l10n/l10n_text.dart';

const kNewsMainTumu = 'tumu';
const kNewsMainSon = 'son_dakika';

const _green = Color(0xFF15573E);
const _mint = Color(0xFFF4F9F6);
const _live = Color(0xFFE11D48);

const _legacyMain = <String, String>{
  'haklar': 'haklar',
  'tedavi': 'saglik',
  'genetik': 'saglik',
  'klinik': 'saglik',
  'erisilebilirlik': 'teknoloji',
  'noroteknoloji': 'teknoloji',
  'diger': 'gundem',
};

class NewsPortalCategory {
  const NewsPortalCategory(this.id, this.label, this.icon);
  final String id;
  final String label;
  final IconData icon;
}

const kNewsPortalCategories = <NewsPortalCategory>[
  NewsPortalCategory('gundem', 'Gündem', Icons.newspaper_rounded),
  NewsPortalCategory('haklar', 'Haklar & Mevzuat', Icons.balance_rounded),
  NewsPortalCategory('saglik', 'Sağlık', Icons.medical_services_rounded),
  NewsPortalCategory('teknoloji', 'Teknoloji', Icons.accessibility_new_outlined),
  NewsPortalCategory('egitim', 'Eğitim', Icons.school_outlined),
  NewsPortalCategory('istihdam', 'İstihdam', Icons.work_outline),
  NewsPortalCategory('sosyal', 'Sosyal Destek', Icons.volunteer_activism_outlined),
  NewsPortalCategory('kultur', 'Kültür', Icons.sports_soccer_outlined),
  NewsPortalCategory('yasam', 'Yaşam', Icons.home_outlined),
];

String foldNewsLabel(String raw) {
  return raw
      .replaceAll('İ', 'i')
      .replaceAll('I', 'ı')
      .replaceAll('Ş', 'ş')
      .replaceAll('Ğ', 'ğ')
      .replaceAll('Ü', 'ü')
      .replaceAll('Ö', 'ö')
      .replaceAll('Ç', 'ç')
      .toLowerCase()
      .replaceAll('ı', 'i')
      .replaceAll('ş', 's')
      .replaceAll('ğ', 'g')
      .replaceAll('ü', 'u')
      .replaceAll('ö', 'o')
      .replaceAll('ç', 'c')
      .trim();
}

String portalMainIdOf(String raw) {
  final folded = foldNewsLabel(raw);
  if (folded.isEmpty) return '';
  if (folded == foldNewsLabel(kNewsMainTumu)) return kNewsMainTumu;
  if (folded == foldNewsLabel(kNewsMainSon) || folded == 'sondakika') {
    return kNewsMainSon;
  }
  for (final c in kNewsPortalCategories) {
    if (folded == c.id || folded == foldNewsLabel(c.label)) return c.id;
  }
  return _legacyMain[folded] ?? '';
}

String newsPortalLabel(String raw) {
  final id = portalMainIdOf(raw);
  if (id == kNewsMainSon) return 'Son Dakika';
  for (final c in kNewsPortalCategories) {
    if (c.id == id) return c.label;
  }
  return 'Haber';
}

IconData newsPortalIcon(String raw) {
  final id = portalMainIdOf(raw);
  if (id == kNewsMainSon) return Icons.bolt_outlined;
  for (final c in kNewsPortalCategories) {
    if (c.id == id) return c.icon;
  }
  return Icons.campaign_outlined;
}

/// Ana kategoriye göre süzer. Son Dakika: son 24 saat veya kategori alanı.
bool newsMatchesPortal(
  DuyuruItem item, {
  required String mainId,
  DateTime? now,
}) {
  if (mainId == kNewsMainTumu) return true;
  final clock = now ?? DateTime.now();
  if (mainId == kNewsMainSon) {
    if (portalMainIdOf(item.category) == kNewsMainSon) return true;
    final at = item.publishAt ?? (item.id < 0 ? null : item.createdAt);
    if (at == null) return false;
    return !at.isAfter(clock) &&
        clock.difference(at) <= const Duration(hours: 24);
  }
  return portalMainIdOf(item.category) == mainId;
}

const _ringOuter = 70.0;
const _ringStroke = 3.0;
const _ringGap = 0.35;
const _ringMax = 12;
const _readRing = Color(0xFFC5CDC8);
const _emptyRing = Color(0xFFD5DDD8);

const _ringColors = <String, Color>{
  kNewsMainTumu: Color(0xFF15573E),
  kNewsMainSon: Color(0xFFE53935),
  'gundem': Color(0xFFF57C00),
  'haklar': Color(0xFF1E88E5),
  'saglik': Color(0xFF00897B),
  'teknoloji': Color(0xFF5E35B1),
  'egitim': Color(0xFF43A047),
  'istihdam': Color(0xFF6D4C41),
  'sosyal': Color(0xFFD81B60),
  'kultur': Color(0xFF8E24AA),
  'yasam': Color(0xFF00ACC1),
};

typedef NewsCoverBuilder = Widget Function(String source, Widget fallback);

Color newsRingColor(String id) => _ringColors[id] ?? _green;

bool newsHasCoverPhoto(DuyuruItem item) => _coverUrlOf(item) != null;

/// Kategorideki en güncel görselli haber. Yoksa null.
String? newsCategoryCoverUrl(Iterable<DuyuruItem> items) {
  DuyuruItem? best;
  DateTime? bestAt;
  for (final item in items) {
    if (_coverUrlOf(item) == null) continue;
    final at = item.publishAt ?? item.createdAt;
    if (best == null || at.isAfter(bestAt!)) {
      best = item;
      bestAt = at;
    }
  }
  if (best == null) return null;
  return _coverUrlOf(best);
}

/// Yeniden eskiye, en fazla 12. true = okunmuş (halkada gri).
List<bool> newsRingReadFlags(Iterable<DuyuruItem> items, Set<int> seenIds) {
  final sorted = [
    for (final item in items) item,
  ]..sort((a, b) {
      final cmp = (b.publishAt ?? b.createdAt).compareTo(a.publishAt ?? a.createdAt);
      if (cmp != 0) return cmp;
      return b.id.compareTo(a.id);
    });
  return [
    for (final item in sorted.take(_ringMax))
      item.id > 0 && seenIds.contains(item.id),
  ];
}

int newsUnreadCount(Iterable<DuyuruItem> items, Set<int> seenIds) {
  var n = 0;
  for (final item in items) {
    if (!(item.id > 0 && seenIds.contains(item.id))) n++;
  }
  return n;
}

String newsRingSemantics({
  required String label,
  required int unread,
  required bool selected,
}) {
  final count = unread <= 0
      ? '$label, okunmamış haber yok'
      : '$label, $unread okunmamış haber';
  return selected ? '$count, seçili' : count;
}

String? _coverUrlOf(DuyuruItem item) {
  if (item.isInstagramEmbed) return null;
  final src = item.imageUrl.trim();
  if (src.isEmpty) return null;
  if (src.startsWith('data:image')) return src;
  if (src.startsWith('http://') || src.startsWith('https://')) return src;
  if (src.startsWith('assets/')) return src;
  return null;
}

class NewsCategoryBar extends StatelessWidget {
  const NewsCategoryBar({
    super.key,
    required this.itemsForPortal,
    required this.seenIds,
    required this.onOpenCategory,
    required this.imageBuilder,
  });

  final List<DuyuruItem> Function(String id) itemsForPortal;
  final Set<int> seenIds;
  final ValueChanged<String> onOpenCategory;
  final NewsCoverBuilder imageBuilder;

  static const _items = <NewsPortalCategory>[
    NewsPortalCategory(kNewsMainTumu, 'Tümü', Icons.grid_view_rounded),
    NewsPortalCategory(kNewsMainSon, 'Son Dakika', Icons.bolt_rounded),
    ...kNewsPortalCategories,
  ];

  List<DuyuruItem> _for(String id) => itemsForPortal(id);

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: _mint,
      child: SizedBox(
        height: 126,
        child: LayoutBuilder(
          builder: (context, constraints) {
            const leftPad = 8.0;
            const minSlot = 74.0;
            final raw = constraints.maxWidth;
            final track = raw.isFinite ? math.max(minSlot, raw - leftPad) : minSlot;
            final count = _items.length;
            final full = (track / minSlot).floor();
            final itemExtent = (full <= 1 || full >= count)
                ? minSlot
                : track / (full - 0.5);
            return ListView.builder(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.fromLTRB(leftPad, 4, 0, 4),
              itemExtent: itemExtent,
              itemCount: count,
              itemBuilder: (context, i) {
                final item = _items[i];
                final matched = _for(item.id);
                final showPhoto = item.id != kNewsMainTumu;
                return _StoryRingCat(
                  key: ValueKey('news-ring-${item.id}'),
                  item: item,
                  live: item.id == kNewsMainSon,
                  coverUrl: showPhoto ? newsCategoryCoverUrl(matched) : null,
                  readFlags: newsRingReadFlags(matched, seenIds),
                  unread: newsUnreadCount(matched, seenIds),
                  slotWidth: itemExtent,
                  imageBuilder: imageBuilder,
                  onTap: () => onOpenCategory(item.id),
                );
              },
            );
          },
        ),
      ),
    );
  }
}

class _StoryRingCat extends StatelessWidget {
  const _StoryRingCat({
    super.key,
    required this.item,
    required this.live,
    required this.coverUrl,
    required this.readFlags,
    required this.unread,
    required this.slotWidth,
    required this.imageBuilder,
    required this.onTap,
  });

  final NewsPortalCategory item;
  final bool live;
  final String? coverUrl;
  final List<bool> readFlags;
  final int unread;
  final double slotWidth;
  final NewsCoverBuilder imageBuilder;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final spoken = newsRingSemantics(
      label: item.label,
      unread: unread,
      selected: false,
    );
    final icon = ColoredBox(
      color: Colors.white,
      child: Center(
        child: Icon(item.icon, size: 26, color: _green),
      ),
    );
    final photo = coverUrl == null ? icon : imageBuilder(coverUrl!, icon);
    return Semantics(
      button: true,
      label: spoken,
      child: ExcludeSemantics(
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(16),
          child: SizedBox(
            width: slotWidth,
            height: 118,
            child: Column(
              children: [
                SizedBox(
                  width: _ringOuter,
                  height: _ringOuter,
                  child: Stack(
                    alignment: Alignment.center,
                    children: [
                      CustomPaint(
                        size: const Size.square(_ringOuter),
                        painter: _StoryRingPainter(
                          readFlags: readFlags,
                          color: newsRingColor(item.id),
                        ),
                      ),
                      const DecoratedBox(
                        decoration: BoxDecoration(
                          color: Colors.white,
                          shape: BoxShape.circle,
                        ),
                        child: SizedBox(width: 64, height: 64),
                      ),
                      ClipOval(
                        child: SizedBox(
                          width: 58,
                          height: 58,
                          child: photo,
                        ),
                      ),
                      if (live)
                        const Positioned(
                          top: 2,
                          right: 2,
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: _live,
                              shape: BoxShape.circle,
                            ),
                            child: SizedBox(width: 8, height: 8),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 4),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 2),
                    child: ClipRect(
                      child: L10nText(
                        item.label,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.center,
                        style: GoogleFonts.nunito(
                          color: _green,
                          fontSize: 12,
                          height: 1.15,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StoryRingPainter extends CustomPainter {
  const _StoryRingPainter({
    required this.readFlags,
    required this.color,
  });

  final List<bool> readFlags;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = (size.shortestSide - _ringStroke) / 2;
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = _ringStroke
      ..strokeCap = StrokeCap.round;

    final n = readFlags.length;
    if (n <= 0) {
      paint
        ..strokeWidth = 2
        ..color = _emptyRing;
      canvas.drawCircle(center, radius, paint);
      return;
    }
    if (n == 1) {
      canvas.drawCircle(
        center,
        radius,
        paint..color = readFlags[0] ? _readRing : color,
      );
      return;
    }
    final sweep = (math.pi * 2 - n * _ringGap) / n;
    final rect = Rect.fromCircle(center: center, radius: radius);
    var start = -math.pi / 2;
    for (var i = 0; i < n; i++) {
      paint.color = readFlags[i] ? _readRing : color;
      canvas.drawArc(rect, start, sweep, false, paint);
      start += sweep + _ringGap;
    }
  }

  @override
  bool shouldRepaint(covariant _StoryRingPainter oldDelegate) {
    if (oldDelegate.color != color) return true;
    if (oldDelegate.readFlags.length != readFlags.length) return true;
    for (var i = 0; i < readFlags.length; i++) {
      if (oldDelegate.readFlags[i] != readFlags[i]) return true;
    }
    return false;
  }
}
