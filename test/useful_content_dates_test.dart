import 'package:engelsizclub/features/useful_opportunities/useful_content_model.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('GitHub Action rows show local date and time', () {
    final item = UsefulContentItem.fromJson({
      'id': 'u1',
      'title': 'Engelli bursu',
      'summary': 'Başvuru açık',
      'body': '',
      'category': 'burs',
      'city': 'Ankara',
      'source_name': 'Aile Bakanlığı',
      'source_url': 'https://example.com',
      'external_id': 'ext-1',
      'content_hash': 'abc',
      'status': 'pending_review',
      'created_at': '2026-11-07T07:30:00Z',
      'published_at': '2026-11-06T12:05:00Z',
      'deadline_at': '2026-12-01T14:00:00Z',
    });
    expect(item.collectedAtLabel, contains('07.11.2026'));
    expect(item.collectedAtLabel, contains(':'));
    expect(item.publishedAtLabel, contains('06.11.2026'));
    expect(item.publishedAtLabel, contains(':'));
    expect(item.deadlineAtLabel, contains('01.12.2026'));
    expect(usefulContentDateTimeLabel(DateTime.utc(2026, 11, 7, 7, 30)),
        matches(RegExp(r'\d{2}\.\d{2}\.2026 \d{2}:\d{2}')));
  });

  test('category filter keeps only the selected bucket', () {
    const destek = UsefulContentItem(
      id: 'd1',
      title: 'NAKİT destek',
      summary: '',
      body: '',
      category: 'destek',
      city: '',
      sourceName: 'Kaynak',
      sourceUrl: 'https://example.com/d',
      externalId: 'd1',
      contentHash: 'd1',
      status: 'published',
    );
    const istihdam = UsefulContentItem(
      id: 'i1',
      title: 'İş ilanı',
      summary: '',
      body: '',
      category: 'istihdam',
      city: '',
      sourceName: 'Kaynak',
      sourceUrl: 'https://example.com/i',
      externalId: 'i1',
      contentHash: 'i1',
      status: 'published',
    );
    final all = usefulContentInCategory([destek, istihdam], 'tumu');
    expect(all, hasLength(2));
    expect(usefulContentInCategory(all, 'destek'), [destek]);
    expect(usefulContentInCategory(all, 'istihdam'), [istihdam]);
  });
}
