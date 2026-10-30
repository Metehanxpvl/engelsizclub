/// Etkinlik tarih parse / durum — Europe/Istanbul (UTC+3, DST yok).
library;

final _monthNum = <String, int>{
  'ocak': 1,
  'oca': 1,
  'subat': 2,
  'şubat': 2,
  'sub': 2,
  'şub': 2,
  'mart': 3,
  'mar': 3,
  'nisan': 4,
  'nis': 4,
  'mayis': 5,
  'mayıs': 5,
  'may': 5,
  'haziran': 6,
  'haz': 6,
  'temmuz': 7,
  'tem': 7,
  'agustos': 8,
  'ağustos': 8,
  'agu': 8,
  'ağu': 8,
  'eylul': 9,
  'eylül': 9,
  'eyl': 9,
  'ekim': 10,
  'eki': 10,
  'kasim': 11,
  'kasım': 11,
  'kas': 11,
  'aralik': 12,
  'aralık': 12,
  'ara': 12,
};

final _recurringRe = RegExp(
  r'her\s+(?:hafta(?:\s+sonu)?|gün|gun|ay|cumartesi|pazar|cuma)|'
  r'sürekli|surekli|devam\s+ediyor|devam\s+etmekte|'
  r'belirsiz|yakında|yakinda|\btba\b|\btbd\b',
  caseSensitive: false,
);

final _isoRe = RegExp(r'\b(20\d{2})-(\d{1,2})-(\d{1,2})\b');
final _dotRe = RegExp(r'\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b');
final _rangeTwoMonthsRe = RegExp(
  r'\b(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+)'
  r'(?:\s+(20\d{2}))?'
  r'\s*[-–—/]\s*'
  r'(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+)'
  r'(?:\s+(20\d{2}))?',
  caseSensitive: false,
);
final _rangeSameMonthRe = RegExp(
  r'\b(\d{1,2})\s*[-–—/]\s*(\d{1,2})\s+'
  r'([A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+)'
  r'(?:\s+(20\d{2}))?',
  caseSensitive: false,
);
final _singleRe = RegExp(
  r'\b(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+)(?:\s+(20\d{2}))?',
  caseSensitive: false,
);

const kEtkinlikStatusPast = 'past';
const kEtkinlikStatusOngoing = 'ongoing';
const kEtkinlikStatusUpcoming = 'upcoming';
const kEtkinlikStatusUnknown = 'unknown';

const kEtkinlikScraperSourceTypes = {
  'avm',
  'belediye',
  'platform',
  'muze',
  'dernek',
};

class EtkinlikDateSpan {
  const EtkinlikDateSpan({
    required this.start,
    required this.end,
    this.yearInferred = false,
  });

  final DateTime start;
  final DateTime end;
  final bool yearInferred;

  String status(DateTime today) {
    final day = dateOnly(today);
    if (dateOnly(end).isBefore(day)) return kEtkinlikStatusPast;
    if (!dateOnly(start).isAfter(day) && !dateOnly(end).isBefore(day)) {
      return kEtkinlikStatusOngoing;
    }
    return kEtkinlikStatusUpcoming;
  }
}

DateTime dateOnly(DateTime dt) => DateTime(dt.year, dt.month, dt.day);

/// UTC+3 sabit. 00:00–03:00 UTC'de yanlış gün çıkmasın.
DateTime istanbulCalendarDate([DateTime? now]) {
  final utc = (now ?? DateTime.now()).toUtc();
  final tr = utc.add(const Duration(hours: 3));
  return DateTime(tr.year, tr.month, tr.day);
}

String istanbulDateYmd([DateTime? now]) {
  final d = istanbulCalendarDate(now);
  final m = d.month.toString().padLeft(2, '0');
  final day = d.day.toString().padLeft(2, '0');
  return '${d.year}-$m-$day';
}

String _foldMonth(String raw) {
  const tr = {
    'ç': 'c',
    'Ç': 'c',
    'ğ': 'g',
    'Ğ': 'g',
    'ı': 'i',
    'I': 'i',
    'İ': 'i',
    'ö': 'o',
    'Ö': 'o',
    'ş': 's',
    'Ş': 's',
    'ü': 'u',
    'Ü': 'u',
  };
  final buf = StringBuffer();
  for (final rune in raw.trim().runes) {
    final ch = String.fromCharCode(rune);
    buf.write(tr[ch] ?? ch.toLowerCase());
  }
  return buf.toString();
}

int? _monthFrom(String raw) {
  final key = _foldMonth(raw);
  if (key.isEmpty) return null;
  return _monthNum[key] ??
      (key.length >= 3 ? _monthNum[key.substring(0, 3)] : null);
}

DateTime? _safeDate(int year, int month, int day) {
  try {
    return DateTime(year, month, day);
  } catch (_) {
    return null;
  }
}

EtkinlikDateSpan? _applyYear({
  required int month,
  required int day,
  required DateTime today,
  int? givenYear,
  int? endMonth,
  int? endDay,
}) {
  var inferred = givenYear == null;
  var year = givenYear ?? today.year;
  var start = _safeDate(year, month, day);
  if (start == null) return null;
  DateTime? end;
  if (endMonth != null && endDay != null) {
    end = _safeDate(year, endMonth, endDay);
    if (end == null) return null;
    if (end.isBefore(start)) {
      end = _safeDate(year + 1, endMonth, endDay);
      if (end == null) return null;
    }
  } else {
    end = start;
  }
  if (inferred &&
      end.isBefore(today) &&
      start.month <= 3 &&
      today.month >= 10) {
    start = _safeDate(year + 1, month, day);
    if (endMonth != null && endDay != null) {
      end = _safeDate(year + 1, endMonth, endDay);
      if (start != null && end != null && end.isBefore(start)) {
        end = _safeDate(year + 2, endMonth, endDay);
      }
    } else {
      end = start;
    }
    if (start == null || end == null) return null;
  }
  return EtkinlikDateSpan(start: start, end: end, yearInferred: inferred);
}

EtkinlikDateSpan? parseEtkinlikSpan(
  String raw, {
  required DateTime today,
}) {
  final text = raw.replaceAll(RegExp(r'\s+'), ' ').trim();
  if (text.isEmpty) return null;
  if (_recurringRe.hasMatch(text)) return null;
  final day = dateOnly(today);

  final iso = _isoRe.allMatches(text).toList();
  if (iso.length >= 2) {
    final a = _safeDate(
      int.parse(iso[0].group(1)!),
      int.parse(iso[0].group(2)!),
      int.parse(iso[0].group(3)!),
    );
    final b = _safeDate(
      int.parse(iso[1].group(1)!),
      int.parse(iso[1].group(2)!),
      int.parse(iso[1].group(3)!),
    );
    if (a != null && b != null) {
      final start = a.isBefore(b) ? a : b;
      final end = a.isBefore(b) ? b : a;
      return EtkinlikDateSpan(start: start, end: end);
    }
  }
  if (iso.length == 1) {
    final d = _safeDate(
      int.parse(iso[0].group(1)!),
      int.parse(iso[0].group(2)!),
      int.parse(iso[0].group(3)!),
    );
    if (d != null) return EtkinlikDateSpan(start: d, end: d);
  }

  final dotted = _dotRe.allMatches(text).toList();
  if (dotted.length >= 2) {
    final a = _safeDate(
      int.parse(dotted[0].group(3)!),
      int.parse(dotted[0].group(2)!),
      int.parse(dotted[0].group(1)!),
    );
    final b = _safeDate(
      int.parse(dotted[1].group(3)!),
      int.parse(dotted[1].group(2)!),
      int.parse(dotted[1].group(1)!),
    );
    if (a != null && b != null) {
      final start = a.isBefore(b) ? a : b;
      final end = a.isBefore(b) ? b : a;
      return EtkinlikDateSpan(start: start, end: end);
    }
  }
  if (dotted.length == 1) {
    final d = _safeDate(
      int.parse(dotted[0].group(3)!),
      int.parse(dotted[0].group(2)!),
      int.parse(dotted[0].group(1)!),
    );
    if (d != null) return EtkinlikDateSpan(start: d, end: d);
  }

  final two = _rangeTwoMonthsRe.firstMatch(text);
  if (two != null) {
    final m1 = _monthFrom(two.group(2)!);
    final m2 = _monthFrom(two.group(5)!);
    if (m1 != null && m2 != null) {
      final y2 = two.group(6) != null ? int.tryParse(two.group(6)!) : null;
      final y1 = two.group(3) != null ? int.tryParse(two.group(3)!) : y2;
      var applied = _applyYear(
        month: m1,
        day: int.parse(two.group(1)!),
        today: day,
        givenYear: y1,
        endMonth: m2,
        endDay: int.parse(two.group(4)!),
      );
      if (applied != null && y2 != null) {
        final end2 = _safeDate(y2, m2, int.parse(two.group(4)!));
        if (end2 != null) {
          applied = EtkinlikDateSpan(
            start: applied.start,
            end: end2,
            yearInferred: false,
          );
        }
      }
      if (applied != null) return applied;
    }
  }

  final same = _rangeSameMonthRe.firstMatch(text);
  if (same != null) {
    final month = _monthFrom(same.group(3)!);
    if (month != null) {
      final year = same.group(4) != null ? int.tryParse(same.group(4)!) : null;
      final applied = _applyYear(
        month: month,
        day: int.parse(same.group(1)!),
        today: day,
        givenYear: year,
        endMonth: month,
        endDay: int.parse(same.group(2)!),
      );
      if (applied != null) return applied;
    }
  }

  final one = _singleRe.firstMatch(text);
  if (one != null) {
    final month = _monthFrom(one.group(2)!);
    if (month != null) {
      final year = one.group(3) != null ? int.tryParse(one.group(3)!) : null;
      return _applyYear(
        month: month,
        day: int.parse(one.group(1)!),
        today: day,
        givenYear: year,
      );
    }
  }
  return null;
}

EtkinlikDateSpan? parseEtkinlikBlob(
  Iterable<String> parts, {
  required DateTime today,
}) {
  for (final part in parts) {
    final parsed = parseEtkinlikSpan(part, today: today);
    if (parsed != null) return parsed;
  }
  return null;
}

bool isUncertainEtkinlikWhen(String raw) {
  final t = raw.trim().toLowerCase();
  if (t.isEmpty) return false;
  return _recurringRe.hasMatch(t);
}

DateTime? parseIsoDate(String? raw) {
  final t = (raw ?? '').trim();
  if (t.isEmpty) return null;
  final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(t);
  if (m == null) return null;
  return _safeDate(
    int.parse(m.group(1)!),
    int.parse(m.group(2)!),
    int.parse(m.group(3)!),
  );
}

String etkinlikStatusFromSpan(EtkinlikDateSpan? span, DateTime today) {
  if (span == null) return kEtkinlikStatusUnknown;
  return span.status(today);
}
