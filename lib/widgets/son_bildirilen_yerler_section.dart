import 'package:flutter/material.dart';

import '../harita_foto_store.dart';
import '../harita_yer_store.dart';
import '../l10n/l10n_text.dart';
import '../meto_theme.dart';
import 'fullscreen_photo_viewer.dart';

/// Harita kategori chip'lerinin altında, merkez listesinin üstünde.
class SonBildirilenYerlerSection extends StatefulWidget {
  const SonBildirilenYerlerSection({
    super.key,
    this.refreshToken = 0,
  });

  /// Yer bildirimi sonrası artırılır; section yeniden yüklenir.
  final int refreshToken;

  @override
  State<SonBildirilenYerlerSection> createState() =>
      _SonBildirilenYerlerSectionState();
}

class _SonBildirilenYerlerSectionState
    extends State<SonBildirilenYerlerSection> {
  bool _loading = true;
  List<HaritaSonBildirilenYer> _items = const [];
  int _total = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant SonBildirilenYerlerSection oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.refreshToken != widget.refreshToken) {
      _load();
    }
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final result = await loadSonBildirilenYerler(limit: 5);
    if (!mounted) return;
    setState(() {
      _items = result.items;
      _total = result.totalCount;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _items.isEmpty) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _header(total: null),
            const SizedBox(height: 10),
            SizedBox(
              height: 36,
              child: Center(
                child: SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: MetoColors.primary,
                  ),
                ),
              ),
            ),
          ],
        ),
      );
    }

    if (_items.isEmpty) {
      return const SizedBox.shrink();
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _header(total: _total),
          const SizedBox(height: 10),
          for (var i = 0; i < _items.length; i++) ...[
            if (i > 0) const SizedBox(height: 8),
            _SonBildirilenRow(item: _items[i]),
          ],
        ],
      ),
    );
  }

  Widget _header({required int? total}) {
    return Row(
      children: [
        Expanded(
          child: L10nText(
            'Son Bildirilen Yerler',
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: MetoColors.foreground,
            ),
          ),
        ),
        if (total != null && total > 0)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: MetoColors.primary.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(999),
            ),
            child: Text(
              'Toplam $total yer bildirildi',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w800,
                color: MetoColors.primary,
              ),
            ),
          ),
      ],
    );
  }
}

class _SonBildirilenRow extends StatelessWidget {
  const _SonBildirilenRow({required this.item});

  final HaritaSonBildirilenYer item;

  static const _green = Color(0xFF1A6B4A);
  static const _grey = Color(0xFF9CA3AF);

  void _openPhoto(BuildContext context, String url) {
    openFullscreenPhotoViewer(
      context,
      image: Image.network(
        url,
        fit: BoxFit.contain,
        webHtmlElementStrategy: WebHtmlElementStrategy.prefer,
        errorBuilder: (_, __, ___) => const Center(
          child: Icon(Icons.broken_image_outlined, color: Colors.white70, size: 48),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final present = item.accessTags.toSet();
    final photos = <String>[
      for (final u in item.photoUrls)
        resolveHaritaPhotoDisplayUrl(u),
    ].where((u) => u.isNotEmpty).toList();
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: MetoColors.card,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: MetoColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  item.maskedReporter,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
              Text(
                item.relativeTime,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: MetoColors.mutedFg,
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            item.placeLine,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: MetoColors.mutedFg,
              height: 1.3,
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final tag in kHaritaErisimSecenekleri)
                _AccessChip(
                  label: tag,
                  active: present.contains(tag),
                  activeColor: _green,
                  inactiveColor: _grey,
                ),
            ],
          ),
          if (photos.isNotEmpty) ...[
            const SizedBox(height: 10),
            SizedBox(
              height: 64,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: photos.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (ctx, i) {
                  final url = photos[i];
                  return Semantics(
                    button: true,
                    label: 'Bildirim fotoğrafı ${i + 1}',
                    child: InkWell(
                      onTap: () => _openPhoto(context, url),
                      borderRadius: BorderRadius.circular(10),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(10),
                        child: Image.network(
                          url,
                          width: 84,
                          height: 64,
                          fit: BoxFit.cover,
                          webHtmlElementStrategy: WebHtmlElementStrategy.prefer,
                          errorBuilder: (_, __, ___) => Container(
                            width: 84,
                            height: 64,
                            color: MetoColors.muted,
                            alignment: Alignment.center,
                            child: const Icon(Icons.broken_image_outlined, size: 20),
                          ),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _AccessChip extends StatelessWidget {
  const _AccessChip({
    required this.label,
    required this.active,
    required this.activeColor,
    required this.inactiveColor,
  });

  final String label;
  final bool active;
  final Color activeColor;
  final Color inactiveColor;

  @override
  Widget build(BuildContext context) {
    final color = active ? activeColor : inactiveColor;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: active
            ? activeColor.withValues(alpha: 0.12)
            : MetoColors.muted.withValues(alpha: 0.55),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(
          color: color.withValues(alpha: active ? 0.35 : 0.25),
        ),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 10,
          fontWeight: FontWeight.w700,
          color: color,
        ),
      ),
    );
  }
}
