import 'package:supabase_flutter/supabase_flutter.dart';

import 'admin_config.dart';

class AccountDeletionRequest {
  const AccountDeletionRequest({
    required this.id,
    required this.userId,
    required this.userEmail,
    required this.displayName,
    required this.reason,
    required this.status,
    required this.createdAt,
    this.processedAt,
    this.processedBy,
    this.adminNote = '',
  });

  final String id;
  final String? userId;
  final String userEmail;
  final String displayName;
  final String reason;
  final String status;
  final DateTime createdAt;
  final DateTime? processedAt;
  final String? processedBy;
  final String adminNote;

  bool get isPending => status == 'pending';

  /// 30 günden kalan gün (0 = bugün/geçmiş).
  int get daysLeft {
    final deadline = createdAt.toUtc().add(const Duration(days: 30));
    final left = deadline.difference(DateTime.now().toUtc()).inDays;
    return left < 0 ? 0 : left;
  }

  factory AccountDeletionRequest.fromJson(Map<String, dynamic> json) {
    return AccountDeletionRequest(
      id: json['id']?.toString() ?? '',
      userId: json['user_id']?.toString(),
      userEmail: (json['user_email']?.toString() ?? '').toLowerCase(),
      displayName: (json['display_name']?.toString() ?? '').trim(),
      reason: (json['reason']?.toString() ?? '').trim(),
      status: (json['status']?.toString() ?? 'pending').toLowerCase(),
      createdAt: DateTime.tryParse(json['created_at']?.toString() ?? '') ??
          DateTime.now().toUtc(),
      processedAt: DateTime.tryParse(json['processed_at']?.toString() ?? ''),
      processedBy: json['processed_by']?.toString(),
      adminNote: (json['admin_note']?.toString() ?? '').trim(),
    );
  }

  static AccountDeletionRequest? tryParse(dynamic raw) {
    if (raw is Map<String, dynamic>) return AccountDeletionRequest.fromJson(raw);
    if (raw is Map) {
      return AccountDeletionRequest.fromJson(Map<String, dynamic>.from(raw));
    }
    return null;
  }
}

Future<AccountDeletionRequest?> fetchMyPendingDeletionRequest() async {
  final client = Supabase.instance.client;
  if (client.auth.currentUser == null) return null;
  try {
    final raw = await client.rpc('get_my_pending_deletion_request');
    return AccountDeletionRequest.tryParse(raw);
  } catch (_) {
    return null;
  }
}

Future<AccountDeletionRequest> createAccountDeletionRequest({
  String reason = '',
  String displayName = '',
}) async {
  final client = Supabase.instance.client;
  if (client.auth.currentUser == null) {
    throw StateError('Giriş yapın.');
  }
  final raw = await client.rpc(
    'create_account_deletion_request',
    params: {
      'p_reason': reason.trim(),
      'p_display_name': displayName.trim(),
    },
  );
  final row = AccountDeletionRequest.tryParse(raw);
  if (row == null) throw StateError('Silme talebi oluşturulamadı.');
  return row;
}

Future<AccountDeletionRequest> cancelAccountDeletionRequest({String? id}) async {
  final client = Supabase.instance.client;
  if (client.auth.currentUser == null) {
    throw StateError('Giriş yapın.');
  }
  final raw = await client.rpc(
    'cancel_account_deletion_request',
    params: {'p_id': id},
  );
  final row = AccountDeletionRequest.tryParse(raw);
  if (row == null) throw StateError('İptal başarısız.');
  return row;
}

Future<int> fetchAdminPendingDeletionCount() async {
  if (!isAppAdmin(Supabase.instance.client.auth.currentUser?.email)) {
    return 0;
  }
  try {
    final raw = await Supabase.instance.client.rpc('admin_pending_deletion_count');
    if (raw is num) return raw.toInt();
    return int.tryParse('$raw') ?? 0;
  } catch (_) {
    return 0;
  }
}

Future<List<AccountDeletionRequest>> fetchAdminDeletionRequests({
  String status = 'pending',
}) async {
  if (!isAppAdmin(Supabase.instance.client.auth.currentUser?.email)) {
    throw StateError('Yalnızca admin.');
  }
  final raw = await Supabase.instance.client.rpc(
    'admin_list_deletion_requests',
    params: {
      'p_status': status,
      'p_limit': 300,
    },
  );
  if (raw is! List) return const [];
  return [
    for (final item in raw)
      if (AccountDeletionRequest.tryParse(item) != null)
        AccountDeletionRequest.tryParse(item)!,
  ];
}

Future<AccountDeletionRequest> adminRejectDeletionRequest({
  required String id,
  String note = '',
}) async {
  if (!isAppAdmin(Supabase.instance.client.auth.currentUser?.email)) {
    throw StateError('Yalnızca admin.');
  }
  final raw = await Supabase.instance.client.rpc(
    'admin_reject_deletion_request',
    params: {
      'p_id': id,
      'p_note': note.trim(),
    },
  );
  final row = AccountDeletionRequest.tryParse(raw);
  if (row == null) throw StateError('Reddetme başarısız.');
  return row;
}

class ProcessAccountDeletionResult {
  const ProcessAccountDeletionResult({
    required this.ok,
    this.error,
    this.steps = const [],
  });

  final bool ok;
  final String? error;
  final List<Map<String, dynamic>> steps;
}

Future<ProcessAccountDeletionResult> adminProcessAccountDeletion(
  String requestId,
) async {
  if (!isAppAdmin(Supabase.instance.client.auth.currentUser?.email)) {
    throw StateError('Yalnızca admin.');
  }
  final res = await Supabase.instance.client.functions.invoke(
    'process-account-deletion',
    body: {'request_id': requestId},
  );
  final data = res.data;
  Map<String, dynamic> map;
  if (data is Map<String, dynamic>) {
    map = data;
  } else if (data is Map) {
    map = Map<String, dynamic>.from(data);
  } else {
    map = {'ok': false, 'error': 'Beklenmeyen yanıt'};
  }
  final stepsRaw = map['steps'];
  final steps = <Map<String, dynamic>>[];
  if (stepsRaw is List) {
    for (final s in stepsRaw) {
      if (s is Map) steps.add(Map<String, dynamic>.from(s));
    }
  }
  final ok = map['ok'] == true;
  final err = map['error']?.toString();
  if (!ok) {
    return ProcessAccountDeletionResult(
      ok: false,
      error: err ?? 'Silme başarısız (HTTP ${res.status})',
      steps: steps,
    );
  }
  return ProcessAccountDeletionResult(ok: true, steps: steps);
}
