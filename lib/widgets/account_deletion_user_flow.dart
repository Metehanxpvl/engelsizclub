import 'package:flutter/material.dart';

import '../account_deletion_store.dart';
import '../l10n/app_strings.dart';
import '../l10n/l10n_text.dart';

/// Profil menüsünden hesap silme talebi oluşturur.
Future<void> showAccountDeletionRequestFlow(
  BuildContext context, {
  required String userEmail,
  required String displayName,
}) async {
  final reasonCtrl = TextEditingController();
  final onay = await showDialog<bool>(
    context: context,
    builder: (dCtx) => AlertDialog(
      title: L10nText(S.t('menu_delete')),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const L10nText(
            'Hesabınız ve ilişkili verileriniz silme sürecine alınır. '
            'Bu işlem geri alınamaz.\n\n'
            'Onayladığınızda talep oluşturulur. 30 gün içinde vazgeçebilir '
            'veya admin onayından sonra hesap kalıcı silinir.',
          ),
          const SizedBox(height: 12),
          TextField(
            controller: reasonCtrl,
            maxLines: 3,
            decoration: const InputDecoration(
              labelText: 'Neden (isteğe bağlı)',
              border: OutlineInputBorder(),
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(dCtx, false),
          child: const L10nText('Vazgeç'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(dCtx, true),
          style: FilledButton.styleFrom(
            backgroundColor: const Color(0xFFEF4444),
          ),
          child: const L10nText('Silme talebi gönder'),
        ),
      ],
    ),
  );
  if (onay != true || !context.mounted) {
    reasonCtrl.dispose();
    return;
  }

  try {
    await createAccountDeletionRequest(
      reason: reasonCtrl.text,
      displayName: displayName,
    );
    reasonCtrl.dispose();
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'Silme talebiniz alındı. 30 gün içinde girişte vazgeçebilirsiniz.',
        ),
      ),
    );
  } catch (e) {
    reasonCtrl.dispose();
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Talep oluşturulamadı: $e')),
    );
  }
}

/// Giriş sonrası bekleyen silme talebi için vazgeç ekranı.
Future<void> maybeShowPendingDeletionCancelDialog(
  BuildContext context, {
  required String userEmail,
}) async {
  final pending = await fetchMyPendingDeletionRequest();
  if (pending == null || !context.mounted) return;

  final days = pending.daysLeft;
  final action = await showDialog<String>(
    context: context,
    barrierDismissible: false,
    builder: (dCtx) => AlertDialog(
      title: const Text('Hesap silme talebi bekliyor'),
      content: Text(
        'Hesabınız ($userEmail) için silme talebi oluşturuldu.\n\n'
        'Otomatik silmeye $days gün kaldı. Vazgeçerseniz hesabınız korunur.',
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(dCtx, 'keep'),
          child: const Text('Talebi koru'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(dCtx, 'cancel'),
          child: const Text('Vazgeç / Talebi iptal et'),
        ),
      ],
    ),
  );

  if (action != 'cancel' || !context.mounted) return;
  try {
    await cancelAccountDeletionRequest(id: pending.id);
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Silme talebi iptal edildi'),
        backgroundColor: Color(0xFF16A34A),
      ),
    );
  } catch (e) {
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('İptal başarısız: $e')),
    );
  }
}
