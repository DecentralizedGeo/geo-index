import 'package:index_engine/index_engine.dart';
import 'package:test/test.dart';

import 'location_test.dart';
import 'process_test.dart';

/// A cell boundary from the H3 C library's own test data
/// (`tests/inputfiles/rand09cells.txt` at the commit `tool/build_h3.sh`
/// builds), as `[longitude, latitude]` pairs, each to nine decimals as the file
/// gives them.
const gulfOfMexicoCell = '89440d8330fffff';
const gulfOfMexicoBoundary = [
  [-87.936372966, 27.349001812],
  [-87.935023507, 27.350392878],
  [-87.935645530, 27.352191682],
  [-87.937617079, 27.352599434],
  [-87.938966570, 27.351208342],
  [-87.938344479, 27.349409524],
];

/// Matches a GeoJSON polygon ring of [positions] and its closing position, to
/// the nine decimals of the H3 test data.
Matcher ringOf(List<List<double>> positions) => pairwiseCompare(
  [...positions, positions.first],
  (List<double> expected, Object? actual) => near(expected).matches(actual, {}),
  'within 1e-9 of',
);

/// A cell from the same test data (`rand07cells.txt`) whose boundary crosses
/// the antimeridian: its first vertex is west of it, the other five east.
const antimeridianCell = '87db92301ffffff';
const antimeridianBoundary = [
  [-179.992664104, -45.419047455],
  [179.999032719, -45.408237916],
  [179.981937569, -45.408682446],
  [179.973139779, -45.419938191],
  [179.981442227, -45.430749842],
  [179.998543196, -45.430303636],
];

/// A cell from the same test data (`rand05cells.txt`) that holds the North
/// Pole: its boundary circles the pole, crossing the antimeridian once.
const northPoleCell = '85032623fffffff';
const northPoleBoundary = [
  [20.229380089, 89.900796050],
  [85.085528952, 89.941929081],
  [-172.280549352, 89.937684450],
  [-112.334903952, 89.893928397],
  [-68.541640464, 89.869343407],
  [-25.830927255, 89.872827683],
];

/// One that holds the South Pole, from the same file.
const southPoleCell = '85f29383fffffff';
const southPoleBoundary = [
  [126.833332400, -89.867510404],
  [84.142735302, -89.881742454],
  [33.715499682, -89.921669732],
  [-57.757362933, -89.949985838],
  [-140.297307936, -89.915696433],
  [170.215354173, -89.880377542],
];

/// Matches a position within 1e-9 of [expected], the nine decimals of the H3
/// test data.
Matcher near(List<double> expected) => predicate(
  (Object? actual) =>
      actual is List &&
      actual.length == 2 &&
      ((actual[0] as num) - expected[0]).abs() < 1e-9 &&
      ((actual[1] as num) - expected[1]).abs() < 1e-9,
  'within 1e-9 of $expected',
);

void main() {
  setUpAll(() => loadH3('build/libh3.so'));

  test('both invariants hold on every attestation of the built cell page', () {
    final items = recordedPageItems(
      'built-base-sepolia-0x3902cc7b-cell-page.json',
      '0x3902cc7b8e415eb1ed9ac496431c31c88023cdbde0821cbb81195a8bcf74fffd',
    );

    expect(items, hasLength(2));
    for (final item in items.values) {
      final result = process(item);
      expect(result['geometry'], isNotNull);
      expectInvariants(result);
    }
  });

  for (final (type, location) in [
    ('h3', gulfOfMexicoCell),
    ('geohash', 'ezs42'),
  ]) {
    test('a $type location that is not text is not location-valid', () {
      // The 0.2 schema with `location` typed `string[]`, as a real legacy
      // schema types it.
      const schema =
          'string lp_version,string srs,string location_type,string[] location';

      final result = process({
        'schema': schema,
        'time': compliantTime,
        'data': encodeFields(schema, {
          ...compliantValues,
          'location_type': type,
          'location': [location],
        }),
      });

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(locationIssues(result), [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });
  }

  group('an h3 location', () {
    test('is mapped as its cell boundary, longitude first', () {
      final result = built({
        'location_type': 'h3',
        'location': gulfOfMexicoCell,
      });

      expect(result['geometry'], {
        'type': 'Polygon',
        'coordinates': [ringOf(gulfOfMexicoBoundary)],
      });
      expect(result['locationValid'], true);
      expect(result['compliant'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });

    test('under an srs off the supported SRS list is still mapped, with '
        'unsupported_srs and no source SRID', () {
      final result = built({
        'srs': 'EPSG:2263',
        'location_type': 'h3',
        'location': gulfOfMexicoCell,
      });

      expect(result['geometry'], {
        'type': 'Polygon',
        'coordinates': [ringOf(gulfOfMexicoBoundary)],
      });
      expect(result['sourceSrid'], isNull);
      expect(result['locationValid'], true);
      expect(locationIssues(result), [issue('unsupported_srs', 'srs')]);
      expectInvariants(result);
    });

    test('across the antimeridian is mapped as two polygons, one each side of '
        'it, as RFC 7946 asks', () {
      final result = built({
        'location_type': 'h3',
        'location': antimeridianCell,
      });

      expect(result['geometry'], containsPair('type', 'MultiPolygon'));
      final polygons = (result['geometry'] as Map)['coordinates'] as List;
      expect(polygons, hasLength(2));
      final rings = [for (final polygon in polygons) (polygon as List).single];
      final positions = [
        for (final ring in rings) ...(ring as List).skip(1).cast<List>(),
      ];
      // Each ring is closed and lies on one side of the antimeridian.
      for (final ring in rings.cast<List>()) {
        expect(ring.first, ring.last);
        final east = (ring.first as List).first as num > 0;
        for (final position in ring.cast<List>()) {
          expect((position.first as num) > 0, east);
        }
      }
      // The cell's vertices, each once, and where each ring meets the
      // antimeridian, between the latitudes of the two edges that cross it.
      expect(
        positions.where((p) => (p.first as num).abs() != 180),
        unorderedMatches([
          for (final vertex in antimeridianBoundary) near(vertex),
        ]),
      );
      final cuts = positions.where((p) => (p.first as num).abs() == 180);
      expect(cuts, hasLength(4));
      for (final cut in cuts) {
        expect(cut.last, inInclusiveRange(-45.430303636, -45.408237916));
      }
      expect(result['locationValid'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });

    // Each row is a cell that holds a pole, its boundary, the pole, and the
    // latitudes of the edge that crosses the antimeridian.
    const poleCells = [
      (northPoleCell, northPoleBoundary, 90, (89.937684450, 89.941929081)),
      (southPoleCell, southPoleBoundary, -90, (-89.915696433, -89.880377542)),
    ];
    for (final (cell, boundary, pole, (low, high)) in poleCells) {
      test('$cell, which holds the pole at latitude $pole, is mapped as one '
          'polygon, its boundary cut at the antimeridian and closed along the '
          'pole', () {
        final result = built({'location_type': 'h3', 'location': cell});

        expect(result['geometry'], containsPair('type', 'Polygon'));
        final ring =
            ((result['geometry'] as Map)['coordinates'] as List).single as List;
        expect(ring.first, ring.last);
        final positions = ring.skip(1).cast<List>();
        expect(
          positions.where((p) => (p.first as num).abs() != 180),
          unorderedMatches([for (final vertex in boundary) near(vertex)]),
        );
        final onAntimeridian = positions.where(
          (p) => (p.first as num).abs() == 180,
        );
        // Where the boundary meets the antimeridian, and the pole, each on
        // both sides of it.
        expect(onAntimeridian, hasLength(4));
        expect(
          onAntimeridian.where((p) => p.last == pole).map((p) => p.first),
          unorderedEquals([180, -180]),
        );
        for (final cut in onAntimeridian.where((p) => p.last != pole)) {
          expect(cut.last, inInclusiveRange(low, high));
        }
        expect(result['locationValid'], true);
        expect(result['issues'], isEmpty);
        expectInvariants(result);
      });
    }

    test('that fits the pattern but is not a real cell is location-valid and '
        'compliant, with no geometry', () {
      // An index whose first digit is b sets H3's reserved high bit, so no
      // cell has one.
      final result = built({
        'location_type': 'h3',
        'location': 'b9440d8330fffff',
      });

      expect(result['geometry'], isNull);
      expect(result['locationValid'], true);
      expect(result['compliant'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });

    // The spec's pattern for an H3 cell index: 15 lower-case hexadecimal
    // digits, the first 8, 9, a or b (D22).
    for (final location in [
      '89440d8330fffffx',
      '89440d8330ffff',
      '89440D8330FFFFF',
      '79440d8330fffff',
      '',
    ]) {
      test('"$location" is not location-valid', () {
        final result = built({'location_type': 'h3', 'location': location});

        expect(result['geometry'], isNull);
        expect(result['locationValid'], false);
        expect(locationIssues(result), [issue('invalid_location', 'location')]);
        expectInvariants(result);
      });
    }
  });

  group('a geohash location', () {
    test('is mapped as its cell rectangle, longitude first', () {
      // The worked example of the geohash article on Wikipedia: `ezs42` is
      // latitude 42.60498046875 ± 0.02197265625 and longitude
      // -5.60302734375 ± 0.02197265625.
      final result = built({'location_type': 'geohash', 'location': 'ezs42'});

      expect(result['geometry'], {
        'type': 'Polygon',
        'coordinates': [
          [
            [-5.625, 42.5830078125],
            [-5.5810546875, 42.5830078125],
            [-5.5810546875, 42.626953125],
            [-5.625, 42.626953125],
            [-5.625, 42.5830078125],
          ],
        ],
      });
      expect(result['locationValid'], true);
      expect(result['compliant'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });

    test('under an srs off the supported SRS list is still mapped, with '
        'unsupported_srs and no source SRID', () {
      final result = built({
        'srs': 'EPSG:2263',
        'location_type': 'geohash',
        'location': 'ezs42',
      });

      expect(
        result['geometry'],
        built({'location_type': 'geohash', 'location': 'ezs42'})['geometry'],
      );
      expect(result['sourceSrid'], isNull);
      expect(result['locationValid'], true);
      expect(locationIssues(result), [issue('unsupported_srs', 'srs')]);
      expectInvariants(result);
    });

    test('longer than 12 characters is location-valid and mapped as the cell '
        'of its first 12, about 4 cm across', () {
      const location = 'u4pruydqqvj8pr9u4pruydqqvj8pr9';
      final result = built({'location_type': 'geohash', 'location': location});

      expect(
        result['geometry'],
        built({
          'location_type': 'geohash',
          'location': location.substring(0, 12),
        })['geometry'],
      );
      // Inside the cell of its first 11, `u4pruydqqvj`, which the geohash
      // article on Wikipedia gives as about 57.64911, 10.40744.
      final ring =
          ((result['geometry'] as Map)['coordinates'] as List).single as List;
      for (final position in ring.cast<List>()) {
        expect(position.first, closeTo(10.40744, 0.00001));
        expect(position.last, closeTo(57.64911, 0.00001));
      }
      expect(result['locationValid'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });

    // The spec's pattern for a geohash: one or more characters of the geohash
    // alphabet, which has no `a`, `i`, `l` or `o`, in lower case (D17).
    for (final location in ['ezs4a', 'EZS42', '']) {
      test('"$location" is not location-valid', () {
        final result = built({
          'location_type': 'geohash',
          'location': location,
        });

        expect(result['geometry'], isNull);
        expect(result['locationValid'], false);
        expect(locationIssues(result), [issue('invalid_location', 'location')]);
        expectInvariants(result);
      });
    }
  });
}
