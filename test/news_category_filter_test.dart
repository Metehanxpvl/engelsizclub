import 'package:engelsizclub/data/duyuru_data.dart';
import 'package:engelsizclub/widgets/news_category_bar.dart';
import 'package:flutter_test/flutter_test.dart';

DuyuruItem _item({
  required int id,
  String category = '',
  DateTime? at,
}) {
  final when = at ?? DateTime(2020, 1, 1);
  return DuyuruItem(
    id: id,
    title: 't',
    body: '',
    imageUrl: 'x',
    createdAt: when,
    publishAt: at,
    category: category,
  );
}

void main() {
  final now = DateTime(2026, 12, 15, 12);

  test('Tumu her kaydi gecirir', () {
    expect(
      newsMatchesPortal(_item(id: 1), mainId: kNewsMainTumu, now: now),
      isTrue,
    );
  });

  test('eski katalog anahtari sagliga duser', () {
    final item = _item(id: 2, category: 'tedavi');
    expect(newsMatchesPortal(item, mainId: 'saglik', now: now), isTrue);
    expect(newsMatchesPortal(item, mainId: 'haklar', now: now), isFalse);
  });

  test('Son Dakika yalniz son 24 saati alir', () {
    final fresh = _item(id: 4, at: now.subtract(const Duration(hours: 2)));
    final old = _item(id: 5, at: now.subtract(const Duration(days: 3)));
    expect(newsMatchesPortal(fresh, mainId: kNewsMainSon, now: now), isTrue);
    expect(newsMatchesPortal(old, mainId: kNewsMainSon, now: now), isFalse);
  });
}
