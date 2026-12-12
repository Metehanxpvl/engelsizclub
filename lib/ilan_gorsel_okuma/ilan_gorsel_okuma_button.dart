import 'dart:async';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../admin_config.dart';
import '../l10n/l10n_text.dart';
import '../meto_theme.dart';
import '../services/image_optimize_service.dart';
import '../services/r2_storage_service.dart';
import 'ilan_gorsel_okuma_flag.dart';
import 'ilan_gorsel_okuma_models.dart';
import 'ilan_gorsel_okuma_service.dart';

/// Yalnız admin + flag açıkken görünür.
class IlanGorselOkumaButton extends StatefulWidget {
  const IlanGorselOkumaButton({
    super.key,
    required this.adminEmail,
    required this.onFilled,
    this.onPhotoUrl,
    this.autoStart = false,
  });

  final String adminEmail;
  final ValueChanged<IlanGorselOkumaSonuc> onFilled;
  final ValueChanged<String>? onPhotoUrl;
  final bool autoStart;

  @override
  State<IlanGorselOkumaButton> createState() => _IlanGorselOkumaButtonState();
}

class _IlanGorselOkumaButtonState extends State<IlanGorselOkumaButton> {
  bool _busy = false;

  bool get _visible =>
      kIlanGorselOkumaAktif && isAppAdmin(widget.adminEmail);

  @override
  void initState() {
    super.initState();
    if (widget.autoStart) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) unawaited(_run());
      });
    }
  }

  Future<void> _run() async {
    if (!_visible || _busy) return;
    setState(() => _busy = true);
    try {
      final file = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        maxWidth: 1600,
        maxHeight: 1600,
        imageQuality: 86,
      );
      if (file == null) return;
      final raw = await file.readAsBytes();
      if (raw.isEmpty) {
        throw IlanGorselOkumaException(kIlanGorselOkunamadi);
      }
      final optimized = await ImageOptimizeService.forVision(raw);
      final url = await R2StorageService.uploadBytes(
        bytes: optimized.bytes,
        fileName: optimized.fileName,
        contentType: optimized.contentType,
      );
      widget.onPhotoUrl?.call(url);
      final sonuc = await okuIlanGorseli(imageUrl: url);
      if (!mounted) return;
      widget.onFilled(sonuc);
    } catch (e) {
      if (!mounted) return;
      final msg = e is IlanGorselOkumaException
          ? e.message
          : kIlanGorselOkunamadi;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(msg)),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_visible) return const SizedBox.shrink();
    return SizedBox(
      width: double.infinity,
      child: OutlinedButton.icon(
        onPressed: _busy ? null : _run,
        icon: _busy
            ? const SizedBox(
                width: 16,
                height: 16,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : const Icon(Icons.image_search_outlined),
        label: L10nText(_busy ? 'Görsel okunuyor…' : 'Görselden Doldur'),
        style: OutlinedButton.styleFrom(
          foregroundColor: MetoColors.primary,
          side: const BorderSide(color: MetoColors.primary),
        ),
      ),
    );
  }
}

class IlanGorselKaynakSatiri extends StatelessWidget {
  const IlanGorselKaynakSatiri({
    super.key,
    required this.kaynak,
    this.kaynakLinki = '',
  });

  final String kaynak;
  final String kaynakLinki;

  @override
  Widget build(BuildContext context) {
    if (!kIlanGorselOkumaAktif) return const SizedBox.shrink();
    final t = kaynak.trim();
    if (t.isEmpty) return const SizedBox.shrink();
    final label = kaynakLinki.trim().isNotEmpty ? '$t · $kaynakLinki' : t;
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Text(
        'Kaynak: $label',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(
          fontSize: 11,
          color: MetoColors.mutedFg,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
