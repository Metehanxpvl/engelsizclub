import 'package:engelsizclub/etkinlik_dates.dart';
import 'package:engelsizclub/gezi_kampanya_store.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final today = DateTime(2026, 10, 15);
  final today30 = DateTime(2026, 10, 30);

  KampanyaItem item({
    String eventDate = '',
    String description = '',
    String title = '',
    String source = kEtkinlikSourceScrape,
    String sourceType = 'avm',
    String? endDate,
    String dateStatus = '',
    bool needsReview = false,
    bool isActive = true,
    String status = '',
  }) {
    return KampanyaItem.fromJson({
      'id': 1,
      'image_url': '',
      'title': title,
      'description': description,
      'event_date': eventDate,
      'source': source,
      'source_type': sourceType,
      'end_date': endDate,
      'date_status': dateStatus,
      'needs_review': needsReview,
      'is_active': isActive,
      'status': status,
      'created_at': '2026-10-01T10:00:00Z',
    });
  }

  test('Istanbul calendar uses UTC+3', () {
    final utcMorning = DateTime.utc(2026, 10, 15, 1, 30);
    expect(istanbulCalendarDate(utcMorning), DateTime(2026, 10, 15));
    final utcEvening = DateTime.utc(2026, 10, 14, 21, 30);
    expect(istanbulCalendarDate(utcEvening), DateTime(2026, 10, 15));
  });

  test('M1 Adana poster range is past on 30 October 2026', () {
    final span = parseEtkinlikSpan('26 Haziran - 5 Temmuz', today: today30)!;
    expect(span.start, DateTime(2026, 6, 26));
    expect(span.end, DateTime(2026, 7, 5));
    expect(span.status(today30), kEtkinlikStatusPast);
  });

  test('ongoing only when start <= today <= end', () {
    expect(
      parseEtkinlikSpan('14–16 Ekim 2026', today: today)!.status(today),
      kEtkinlikStatusOngoing,
    );
    expect(
      parseEtkinlikSpan('16 Ekim 2026', today: today)!.status(today),
      kEtkinlikStatusUpcoming,
    );
    expect(
      parseEtkinlikSpan('14 Ekim 2026', today: today)!.status(today),
      kEtkinlikStatusPast,
    );
  });

  test('uncertain phrases do not parse', () {
    expect(parseEtkinlikSpan('Devam ediyor', today: today), isNull);
    expect(parseEtkinlikSpan('Her Cumartesi', today: today), isNull);
  });

  test('scraper past and unknown are hidden; user records stay', () {
    final past = item(
      eventDate: '26 Haziran - 5 Temmuz',
      title: 'Oyun Akademisi',
    );
    expect(etkinlikShouldAppearOnFeed(past, today: today30), isFalse);

    final unknown = item(eventDate: 'Devam ediyor', title: 'Animasyon');
    expect(etkinlikShouldAppearOnFeed(unknown, today: today30), isFalse);

    final userUnknown = item(
      eventDate: 'Devam ediyor',
      source: kEtkinlikSourceUser,
      sourceType: 'kullanici',
      status: kEtkinlikStatusApproved,
    );
    expect(etkinlikShouldAppearOnFeed(userUnknown, today: today30), isTrue);

    final live = item(eventDate: '10 Kasım 2026');
    expect(etkinlikShouldAppearOnFeed(live, today: today), isTrue);
  });

  test('Devam ediyor label only when actually ongoing', () {
    final fake = item(eventDate: 'Devam ediyor', title: 'Oyun Akademisi');
    expect(etkinlikDisplayWhenLabel(fake, today: today30), isEmpty);

    final ongoing = item(eventDate: '14–16 Ekim 2026');
    expect(etkinlikStatusForItem(ongoing, today: today), kEtkinlikStatusOngoing);
    expect(etkinlikDisplayWhenLabel(ongoing, today: today), isNot(equals('')));
  });

  test('legacy json without new columns still parses', () {
    final k = KampanyaItem.fromJson({
      'id': 8,
      'image_url': 'https://example.com/a.jpg',
      'created_at': '2026-09-20T10:00:00Z',
    });
    expect(k.endDate, isNull);
    expect(k.dateStatus, isEmpty);
    expect(k.needsReview, isFalse);
    expect(k.sourceType, isEmpty);
    expect(k.accessibilityTags, isEmpty);
  });
}
