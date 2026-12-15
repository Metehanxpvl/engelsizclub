import 'package:engelsizclub/data/duyuru_data.dart';
import 'package:engelsizclub/duyuru_store.dart';
import 'package:engelsizclub/widgets/news_category_bar.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

DuyuruItem _item({
  required int id,
  String category = '',
  DateTime? at,
  String imageUrl = 'x',
}) {
  final when = at ?? DateTime(2020, 1, 1);
  return DuyuruItem(
    id: id,
    title: 't',
    body: '',
    imageUrl: imageUrl,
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

  test('basliktan kategori bulur', () {
    String idOf(String title) =>
        portalMainIdOfItem(_item(id: 1, category: '').copyWith(title: title));
    expect(
      idOf("Gaziantepli Büşra Kaygın, Avrupa şampiyonu milli takımda"),
      'spor',
    );
    expect(
      idOf("Down sendromlu yüzücü Alperen Menç'in yeni hedefi"),
      'spor',
    );
    expect(
      idOf(
        "Türkiye'nin ilk engelli okulunda öğrenciler eğitim, spor ve sanatla hazırlanıyor",
      ),
      'egitim',
    );
    expect(idOf("Aksaray İŞKUR'dan engelli iş görüşmesi"), 'istihdam');
    expect(idOf('Vasi ataması nasıl yapılır?'), 'haklar');
    expect(idOf('Trafik sigortasında engelli indirimi'), 'haklar');
    expect(idOf("Büyükşehir Belediyesi'nden ergoterapi hizmeti"), 'saglik');
    expect(idOf('3 Aralık Dünya Engelliler Günü'), 'gundem');
  });

  test('Son Dakika yalniz son 24 saati alir', () {
    final fresh = _item(id: 4, at: now.subtract(const Duration(hours: 2)));
    final old = _item(id: 5, at: now.subtract(const Duration(days: 3)));
    expect(newsMatchesPortal(fresh, mainId: kNewsMainSon, now: now), isTrue);
    expect(newsMatchesPortal(old, mainId: kNewsMainSon, now: now), isFalse);
  });

  test('kapak once okunmamis gorseli secer', () {
    final olderUnread = _item(
      id: 1,
      at: DateTime(2026, 1, 1),
      imageUrl: 'https://example.com/old.jpg',
    );
    final newestRead = _item(
      id: 4,
      at: DateTime(2026, 7, 1),
      imageUrl: 'https://example.com/read.jpg',
    );
    final unreadPhoto = _item(
      id: 3,
      at: DateTime(2026, 3, 1),
      imageUrl: 'https://example.com/new.jpg',
    );
    final textOnly = _item(id: 2, at: DateTime(2026, 6, 1));
    final items = [olderUnread, newestRead, unreadPhoto, textOnly];
    expect(
      newsCategoryCoverItem(items, {4})?.id,
      3,
    );
    expect(newsCategoryCoverItem(items, {1, 3, 4})?.id, 4);
    expect(newsCategoryCoverItem([textOnly], const {}), isNull);
    expect(newsHasCoverPhoto(textOnly), isFalse);
  });

  test('halka sirasi okunmamis gorseli one alir', () {
    final unreadNewPhoto = _item(
      id: 1,
      at: DateTime(2026, 5, 1),
      imageUrl: 'https://example.com/a.jpg',
    );
    final unreadOldPhoto = _item(
      id: 2,
      at: DateTime(2026, 1, 1),
      imageUrl: 'https://example.com/b.jpg',
    );
    final unreadText = _item(id: 3, at: DateTime(2026, 6, 1));
    final readPhoto = _item(
      id: 4,
      at: DateTime(2026, 7, 1),
      imageUrl: 'https://example.com/c.jpg',
    );
    final ordered = newsRingOrdered(
      [readPhoto, unreadText, unreadOldPhoto, unreadNewPhoto],
      {4},
    );
    expect(ordered.map((e) => e.id).toList(), [1, 2, 3, 4]);
  });

  test('negatif id okununca okundu sayilir', () {
    final item = _item(
      id: -8,
      at: DateTime(2026, 2, 2),
      imageUrl: 'https://example.com/n.jpg',
    );
    expect(newsUnreadCount([item], const {}), 1);
    expect(newsUnreadCount([item], {-8}), 0);
    expect(newsRingReadFlags([item], {-8}), [true]);
    expect(newsCategoryCoverItem([item], {-8})?.id, -8);
  });

  test('negatif id cihazda saklanir', () async {
    TestWidgetsFlutterBinding.ensureInitialized();
    SharedPreferences.setMockInitialValues({});
    await markDuyuruSeen(email: '', id: -8);
    expect(await loadSeenDuyuruIds(''), contains(-8));
    await markDuyuruSeen(email: '', id: 0);
    expect(await loadSeenDuyuruIds(''), isNot(contains(0)));
  });

  test('bos kategori atlanir sonraki dolu kategori gelir', () {
    final tech = _item(
      id: 10,
      category: 'teknoloji',
      at: DateTime(2026, 3, 1),
      imageUrl: 'https://example.com/t.jpg',
    );
    final shared = _item(
      id: 9,
      category: 'saglik',
      at: DateTime(2026, 4, 1),
      imageUrl: 'https://example.com/z.jpg',
    );
    final pages = newsRingPlaylist(
      categoryIds: const ['son_dakika', 'teknoloji', 'egitim', 'saglik'],
      itemsFor: (id) {
        if (id == 'son_dakika' || id == 'saglik') return [shared];
        if (id == 'teknoloji') return [tech];
        return const [];
      },
      seenIds: const {},
    );
    expect(
      pages.map((p) => p.categoryId).toList(),
      ['son_dakika', 'teknoloji', 'saglik'],
    );
    expect(newsRingStartIndex(pages, 'teknoloji'), 1);
    expect(newsRingStartIndex(pages, 'saglik'), 2);
    expect(newsRingStartIndex(pages, 'egitim'), -1);
    expect(pages[2].item.id, 9);
  });

  test('halka en fazla 12 parca ve okunani gri sayar', () {
    final items = [
      for (var i = 1; i <= 14; i++)
        _item(id: i, at: DateTime(2026, 1, i)),
    ];
    final flags = newsRingReadFlags(items, {14, 13});
    expect(flags, hasLength(12));
    expect(flags.first, isTrue);
    expect(flags[1], isTrue);
    expect(flags[2], isFalse);
    expect(newsUnreadCount(items, {14}), 13);
    expect(
      newsRingReadFlags([_item(id: 1)], const {}),
      [false],
    );
    expect(newsRingReadFlags(<DuyuruItem>[], <int>{}), isEmpty);
  });

  testWidgets('halkalar mobil ve web genislikte tasmaz', (tester) async {
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final items = [
      _item(id: 1, category: 'gundem'),
      _item(id: 2, category: 'saglik', at: DateTime(2026, 5, 1)),
    ];

    for (final width in [390.0, 1280.0]) {
      await tester.binding.setSurfaceSize(Size(width, 800));
      String? picked;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: NewsCategoryBar(
              itemsForPortal: (id) => [
                for (final n in items)
                  if (newsMatchesPortal(n, mainId: id)) n,
              ],
              seenIds: const {1},
              imageBuilder: (source, fallback) => fallback,
              onOpenCategory: (id) => picked = id,
            ),
          ),
        ),
      );
      await tester.pump();

      expect(tester.takeException(), isNull);
      expect(
        find.bySemanticsLabel('Tümü, 1 okunmamış haber'),
        findsOneWidget,
      );
      expect(
        find.bySemanticsLabel('Gündem, okunmamış haber yok'),
        findsOneWidget,
      );
      final ring = tester.getSize(
        find.descendant(
          of: find.byKey(const ValueKey('news-ring-tumu')),
          matching: find.byType(CustomPaint),
        ),
      );
      expect(ring.width, inInclusiveRange(68, 72));
      expect(ring.height, ring.width);
      expect(find.byIcon(Icons.grid_view_rounded), findsOneWidget);
      expect(find.byIcon(Icons.newspaper_rounded), findsOneWidget);
      expect(find.byIcon(Icons.sports_soccer_rounded), findsOneWidget);
      expect(find.byIcon(Icons.bolt_rounded), findsOneWidget);
      if (width == 1280) {
        expect(find.byIcon(Icons.medical_services_rounded), findsOneWidget);
      }

      final tumu = tester.widget<Text>(
        find.byWidgetPredicate((w) => w is Text && w.data == 'Tümü'),
      );
      expect(tumu.style?.fontWeight, FontWeight.w800);
      expect(tumu.style?.fontSize, 12);

      final edgeKey = width == 390 ? 'news-ring-haklar' : 'news-ring-saglik';
      final edge = tester.getRect(find.byKey(ValueKey(edgeKey)));
      if (width == 390) {
        expect(edge.center.dx, greaterThan(width - 8));
        expect(edge.left, lessThan(width));
      } else {
        expect(edge.right, lessThan(width));
      }

      await tester.tap(find.byKey(const ValueKey('news-ring-gundem')));
      await tester.pump();
      expect(picked, 'gundem');
    }
  });
}
