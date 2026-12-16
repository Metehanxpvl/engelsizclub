import 'package:engelsizclub/pages/ilanlar_page.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('parseIlanSortPrice', () {
    test('parses TR thousands and TL suffix', () {
      expect(parseIlanSortPrice('1.000 TL'), 1000);
      expect(parseIlanSortPrice('10000'), 10000);
      expect(parseIlanSortPrice('100.000'), 100000);
      expect(parseIlanSortPrice('1.000.000 TL'), 1000000);
    });

    test('parses decimal comma', () {
      expect(parseIlanSortPrice('49,90'), 49.9);
    });

    test('ranges use the first number', () {
      expect(parseIlanSortPrice('500 1000'), 500);
      expect(parseIlanSortPrice('500-1000'), 500);
      expect(parseIlanSortPrice('₺400–600/seans'), 400);
    });

    test('empty and fiyatsız → null', () {
      expect(parseIlanSortPrice(null), isNull);
      expect(parseIlanSortPrice(''), isNull);
      expect(parseIlanSortPrice('—'), isNull);
      expect(parseIlanSortPrice('000 TL'), isNull);
      expect(parseIlanSortPrice('ücretsiz'), isNull);
    });
  });

  group('compareIlanSortByPrice nulls last', () {
    test('nulls go last for ascending and descending', () {
      final items = <({int id, double? price})>[
        (id: 1, price: null),
        (id: 3, price: 100),
        (id: 2, price: 50),
        (id: 4, price: null),
      ];

      final asc = List.of(items)
        ..sort(
          (a, b) => compareIlanSortByPrice(
            priceA: a.price,
            priceB: b.price,
            idA: a.id,
            idB: b.id,
            ascending: true,
          ),
        );
      expect(asc.map((e) => e.id), [2, 3, 4, 1]);

      final desc = List.of(items)
        ..sort(
          (a, b) => compareIlanSortByPrice(
            priceA: a.price,
            priceB: b.price,
            idA: a.id,
            idB: b.id,
            ascending: false,
          ),
        );
      expect(desc.map((e) => e.id), [3, 2, 4, 1]);
    });

    test('equal prices → newer id first', () {
      final items = <({int id, double? price})>[
        (id: 10, price: 100),
        (id: 30, price: 100),
        (id: 20, price: 100),
      ];
      items.sort(
        (a, b) => compareIlanSortByPrice(
          priceA: a.price,
          priceB: b.price,
          idA: a.id,
          idB: b.id,
          ascending: true,
        ),
      );
      expect(items.map((e) => e.id), [30, 20, 10]);
    });
  });
}
