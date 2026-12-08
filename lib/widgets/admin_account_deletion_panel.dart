import 'dart:async';

import 'package:flutter/material.dart';

import '../account_deletion_store.dart';
import '../meto_theme.dart';

/// Admin: Hesap Silme Talepleri listesi + Onayla/Reddet.
class AdminAccountDeletionPanel extends StatefulWidget {
  const AdminAccountDeletionPanel({super.key, required this.onBack});

  final VoidCallback onBack;

  @override
  State<AdminAccountDeletionPanel> createState() =>
      _AdminAccountDeletionPanelState();
}

class _AdminAccountDeletionPanelState extends State<AdminAccountDeletionPanel> {
  String _filter = 'pending';
  List<AccountDeletionRequest> _rows = const [];
  bool _loading = true;
  String? _error;
  String? _busyId;
  Timer? _poll;

  static const _filters = <(String, String)>[
    ('pending', 'Bekleyen'),
    ('approved', 'Onaylanan'),
    ('rejected', 'Reddedilen'),
    ('cancelled', 'İptal'),
    ('all', 'Tümü'),
  ];

  @override
  void initState() {
    super.initState();
    _reload();
    _poll = Timer.periodic(const Duration(seconds: 25), (_) {
      if (mounted) unawaited(_reload(silent: true));
    });
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _reload({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final rows = await fetchAdminDeletionRequests(status: _filter);
      if (!mounted) return;
      setState(() {
        _rows = rows;
        _loading = false;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = '$e';
      });
    }
  }

  Future<void> _reject(AccountDeletionRequest row) async {
    final noteCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Talebi reddet'),
        content: TextField(
          controller: noteCtrl,
          maxLines: 3,
          decoration: const InputDecoration(
            labelText: 'Admin notu (isteğe bağlı)',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Vazgeç'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Reddet'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _busyId = row.id);
    try {
      await adminRejectDeletionRequest(id: row.id, note: noteCtrl.text);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Talep reddedildi')),
      );
      await _reload();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Reddetme hatası: $e')),
      );
    } finally {
      noteCtrl.dispose();
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _approveAndDelete(AccountDeletionRequest row) async {
    final confirmCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Onayla ve Sil'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Bu hesap ve tüm verileri KALICI olarak silinecek. Geri alınamaz.',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 12),
            Text(
              'Onaylamak için e-postayı yazın:\n${row.userEmail}',
              style: TextStyle(color: MetoColors.mutedFg, fontSize: 13),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: confirmCtrl,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'E-posta',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Vazgeç'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFEF4444),
            ),
            onPressed: () {
              final typed = confirmCtrl.text.trim().toLowerCase();
              if (typed != row.userEmail.toLowerCase()) {
                ScaffoldMessenger.of(ctx).showSnackBar(
                  const SnackBar(content: Text('E-posta eşleşmiyor')),
                );
                return;
              }
              Navigator.pop(ctx, true);
            },
            child: const Text('Onayla ve Sil'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) {
      confirmCtrl.dispose();
      return;
    }
    confirmCtrl.dispose();

    setState(() => _busyId = row.id);
    try {
      final result = await adminProcessAccountDeletion(row.id);
      if (!mounted) return;
      if (!result.ok) {
        final stepFail = result.steps
            .where((s) => s['ok'] == false)
            .map((s) => '${s['step']}: ${s['detail'] ?? ''}')
            .join('\n');
        await showDialog<void>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Silme başarısız'),
            content: SingleChildScrollView(
              child: Text(
                [
                  result.error ?? 'Bilinmeyen hata',
                  if (stepFail.isNotEmpty) '',
                  if (stepFail.isNotEmpty) stepFail,
                ].join('\n'),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Tamam'),
              ),
            ],
          ),
        );
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Hesap silindi'),
          backgroundColor: Color(0xFF16A34A),
        ),
      );
      setState(() => _filter = 'approved');
      await _reload();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Hata: $e')),
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 8, bottom: 8),
          child: Row(
            children: [
              IconButton(
                onPressed: widget.onBack,
                style: IconButton.styleFrom(backgroundColor: MetoColors.muted),
                icon: const Icon(Icons.arrow_back, size: 18),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Hesap Silme Talepleri',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
              IconButton(
                tooltip: 'Yenile',
                onPressed: () => _reload(),
                icon: Icon(Icons.refresh, color: MetoColors.primary),
              ),
            ],
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              for (final e in _filters)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(e.$2),
                    selected: _filter == e.$1,
                    onSelected: (_) {
                      setState(() => _filter = e.$1);
                      unawaited(_reload());
                    },
                    selectedColor: MetoColors.selectedBg,
                    labelStyle: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 12,
                      color: _filter == e.$1
                          ? MetoColors.primary
                          : MetoColors.mutedFg,
                    ),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              _error!,
              style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12),
            ),
          ),
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(24),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_rows.isEmpty)
          Padding(
            padding: const EdgeInsets.all(24),
            child: Text(
              'Bu filtrede talep yok.',
              textAlign: TextAlign.center,
              style: TextStyle(color: MetoColors.mutedFg),
            ),
          )
        else
          Expanded(
            child: ListView.separated(
              itemCount: _rows.length,
              separatorBuilder: (_, __) => const SizedBox(height: 8),
              itemBuilder: (context, i) {
                final row = _rows[i];
                final busy = _busyId == row.id;
                final days = row.daysLeft;
                final urgent = row.isPending && days <= 7;
                return Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: MetoColors.muted.withValues(alpha: 0.55),
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(
                      color: urgent
                          ? const Color(0xFFF97316)
                          : MetoColors.border,
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              row.displayName.isEmpty
                                  ? row.userEmail
                                  : row.displayName,
                              style: const TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 15,
                              ),
                            ),
                          ),
                          if (row.isPending)
                            Text(
                              '$days gün kaldı',
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 12,
                                color: urgent
                                    ? const Color(0xFFEA580C)
                                    : MetoColors.mutedFg,
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        row.userEmail,
                        style: TextStyle(
                          fontSize: 12,
                          color: MetoColors.mutedFg,
                        ),
                      ),
                      if (row.reason.isNotEmpty) ...[
                        const SizedBox(height: 8),
                        Text(
                          row.reason,
                          style: const TextStyle(fontSize: 13, height: 1.35),
                        ),
                      ],
                      const SizedBox(height: 6),
                      Text(
                        'Talep: ${_fmt(row.createdAt)} · ${row.status}',
                        style: TextStyle(
                          fontSize: 11,
                          color: MetoColors.mutedFg,
                        ),
                      ),
                      if (row.adminNote.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(
                          'Not: ${row.adminNote}',
                          style: TextStyle(
                            fontSize: 11,
                            color: MetoColors.mutedFg,
                          ),
                        ),
                      ],
                      if (row.isPending) ...[
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            Expanded(
                              child: FilledButton(
                                style: FilledButton.styleFrom(
                                  backgroundColor: const Color(0xFFEF4444),
                                ),
                                onPressed: busy
                                    ? null
                                    : () => _approveAndDelete(row),
                                child: busy
                                    ? const SizedBox(
                                        width: 18,
                                        height: 18,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                          color: Colors.white,
                                        ),
                                      )
                                    : const Text('Onayla ve Sil'),
                              ),
                            ),
                            const SizedBox(width: 8),
                            OutlinedButton(
                              onPressed: busy ? null : () => _reject(row),
                              child: const Text('Reddet'),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                );
              },
            ),
          ),
      ],
    );
  }

  String _fmt(DateTime d) {
    final l = d.toLocal();
    return '${l.day.toString().padLeft(2, '0')}.'
        '${l.month.toString().padLeft(2, '0')}.'
        '${l.year} ${l.hour.toString().padLeft(2, '0')}:'
        '${l.minute.toString().padLeft(2, '0')}';
  }
}
