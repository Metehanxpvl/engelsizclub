import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../data/duyuru_data.dart';
import '../l10n/l10n_text.dart';

const kNewsMainTumu = 'tumu';
const kNewsMainSon = 'son_dakika';

const _green = Color(0xFF15573E);
const _mint = Color(0xFFF4F9F6);
const _mintDeep = Color(0xFFE6F0EC);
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
  NewsPortalCategory('gundem', 'Gündem', Icons.newspaper_outlined),
  NewsPortalCategory('haklar', 'Haklar & Mevzuat', Icons.gavel_outlined),
  NewsPortalCategory('saglik', 'Sağlık', Icons.medical_services_outlined),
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

/// İnce, tek satır, yatay kaydırılan güncel başlık şeridi. Liste boşsa gizlenir.
class NewsTickerStrip extends StatelessWidget {
  const NewsTickerStrip({super.key, required this.titles});

  final List<String> titles;

  @override
  Widget build(BuildContext context) {
    final lines = [
      for (final t in titles)
        if (t.trim().isNotEmpty) t.trim(),
    ];
    if (lines.isEmpty) return const SizedBox.shrink();
    return ColoredBox(
      color: _mintDeep,
      child: SizedBox(
        height: 36,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          itemCount: lines.length,
          separatorBuilder: (_, __) => Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8),
            child: Center(
              child: Container(
                width: 4,
                height: 4,
                decoration: const BoxDecoration(
                  color: _green,
                  shape: BoxShape.circle,
                ),
              ),
            ),
          ),
          itemBuilder: (context, i) {
            return Center(
              child: Text(
                lines[i],
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: GoogleFonts.nunito(
                  color: _green,
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

class NewsCategoryBar extends StatelessWidget {
  const NewsCategoryBar({
    super.key,
    required this.mainId,
    required this.onSelect,
  });

  final String mainId;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    final items = <NewsPortalCategory>[
      const NewsPortalCategory(kNewsMainTumu, 'Tümü', Icons.apps_outlined),
      const NewsPortalCategory(
        kNewsMainSon,
        'Son Dakika',
        Icons.bolt_outlined,
      ),
      ...kNewsPortalCategories,
    ];
    return ColoredBox(
      color: _mint,
      child: SizedBox(
        height: 92,
        child: ListView.builder(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          itemCount: items.length,
          itemBuilder: (context, i) {
            final item = items[i];
            return _CircleCat(
              item: item,
              selected: mainId == item.id,
              live: item.id == kNewsMainSon,
              onTap: () => onSelect(item.id),
            );
          },
        ),
      ),
    );
  }
}

class _CircleCat extends StatelessWidget {
  const _CircleCat({
    required this.item,
    required this.selected,
    required this.live,
    required this.onTap,
  });

  final NewsPortalCategory item;
  final bool selected;
  final bool live;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final label = selected ? '${item.label}, seçili' : item.label;
    return Semantics(
      button: true,
      selected: selected,
      label: 'Kategori: $label',
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(16),
          child: SizedBox(
            width: 76,
            child: Column(
              children: [
                Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: selected ? _green : Colors.white,
                    border: Border.all(
                      color: selected ? _green : _mintDeep,
                      width: selected ? 2 : 1,
                    ),
                  ),
                  child: Icon(
                    item.icon,
                    size: 22,
                    color: selected ? Colors.white : _green,
                  ),
                ),
                const SizedBox(height: 4),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    if (live) ...[
                      Container(
                        width: 6,
                        height: 6,
                        decoration: const BoxDecoration(
                          color: _live,
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 3),
                    ],
                    Flexible(
                      child: L10nText(
                        item.label,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.center,
                        style: GoogleFonts.nunito(
                          color: _green,
                          fontSize: 11,
                          height: 1.1,
                          fontWeight:
                              selected ? FontWeight.w800 : FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class NewsNoticeRow extends StatelessWidget {
  const NewsNoticeRow({
    super.key,
    required this.item,
    required this.unseen,
    required this.onTap,
  });

  final DuyuruItem item;
  final bool unseen;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final title = item.title.trim().isEmpty ? 'Duyuru' : item.title.trim();
    final summary = item.body.trim();
    final label = unseen ? 'Duyuru: $title, yeni' : 'Duyuru: $title';
    return Semantics(
      button: true,
      label: label,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
        child: Material(
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(14),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 64),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                child: Row(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        width: 48,
                        height: 48,
                        color: _mintDeep,
                        alignment: Alignment.center,
                        child: Icon(
                          newsPortalIcon(item.category),
                          color: _green,
                          size: 22,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.nunito(
                              color: _green,
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          if (summary.isNotEmpty) ...[
                            const SizedBox(height: 2),
                            Text(
                              summary,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.nunito(
                                color: _green.withValues(alpha: 0.72),
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    if (unseen) ...[
                      const SizedBox(width: 6),
                      Container(
                        width: 22,
                        height: 22,
                        alignment: Alignment.center,
                        decoration: const BoxDecoration(
                          color: _live,
                          shape: BoxShape.circle,
                        ),
                        child: Text(
                          '1',
                          style: GoogleFonts.nunito(
                            color: Colors.white,
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                    const Icon(Icons.chevron_right, color: _green, size: 22),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
