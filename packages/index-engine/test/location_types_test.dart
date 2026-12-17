import 'dart:convert';

import 'package:test/test.dart';

import 'location_test.dart';
import 'process_test.dart';

// The location types beyond GeoJSON and WKT that the location pass reads
// (design §7.3, O4, O5, D19 to D21). A case sent through `built` or built on
// its own schema string is ABI-encoded here, never recorded; a recorded case
// names its fixture.
void main() {
  group('a coordinate pair whose location type names its axis order', () {
    // Each row is a location type, a value written in the order it names, an
    // `srs` whose axis order agrees, and the point, longitude first.
    const named = [
      (
        'coordinate-decimal+lat-lon',
        '40.7128,-74.0060',
        'EPSG:4326',
        (-74.006, 40.7128),
      ),
      // The example in the O4 table (design §17).
      ('coordinate-decimal+lon-lat', '-103.77, 44.96', crs84, (-103.77, 44.96)),
      // The spec's form: a JSON array of two numbers.
      (
        'coordinate-decimal+lon-lat',
        '[-103.77, 44.96]',
        crs84,
        (-103.77, 44.96),
      ),
    ];
    for (final (type, location, srs, (x, y)) in named) {
      test('that is "$location" under "$type" is mapped at ($x, $y)', () {
        final result = built({
          'srs': srs,
          'location_type': type,
          'location': location,
        });

        expect(result['geometry'], {
          'type': 'Point',
          'coordinates': [x, y],
        });
        expect(result['locationValid'], true);
        expect(locationIssues(result), isEmpty);
        expectInvariants(result);
      });
    }

    test('of the three real records under EPSG:3857 is degrees, so it is '
        'location-valid with srs_contradicts_values and no geometry', () {
      // Optimism's legacy schema `0xba4171c9…`, the same string as Sepolia's.
      final items = recordedPageItems(
        'optimism-legacy-page-1.json',
        '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2',
      );
      final pairs = [
        for (final item in items.values)
          if (process(item)
              case {'base': {'location_type': 'coordinate-decimal+lat-lon'}} &&
                  final result)
            result,
      ];

      expect(pairs, hasLength(3));
      for (final result in pairs) {
        expect(result['base'], containsPair('location', '40.7128,-74.0060'));
        expect(result['geometry'], null);
        expect(result['sourceSrid'], 3857);
        expect(result['locationValid'], true);
        expect(locationIssues(result), [
          issue('srs_contradicts_values', 'srs'),
        ]);
        expectInvariants(result);
      }
    });
  });

  group('a text pair whose axis order its type does not name (O5)', () {
    // Pairs whose numbers prove the order: one value is above 90, so it is
    // the longitude, or the two are equal. Each row is a value and the point
    // it is mapped to, longitude first; all but the last are real records'
    // values (rules-vs-data).
    const proven = [
      ('172.6775,-34.42656', (172.6775, -34.42656)),
      ('38.8738,-106.0709', (-106.0709, 38.8738)),
      // Two equal values are the same point in either order.
      ('0.0000,0.0000', (0.0, 0.0)),
      // A latitude of 90 is in range, so only the first can be longitude.
      ('120,90', (120.0, 90.0)),
    ];
    for (final (location, (x, y)) in proven) {
      test('that is "$location" is mapped at ($x, $y)', () {
        final result = built({
          'srs': 'EPSG:4326',
          'location_type': 'DecimalDegrees<string>',
          'location': location,
        });

        expect(result['geometry'], {
          'type': 'Point',
          'coordinates': [x, y],
        });
        expect(result['locationValid'], true);
        expect(locationIssues(result), isEmpty);
        expectInvariants(result);
      });
    }

    // Every spelling O5 covers, compared without regard to case (O4).
    const spellings = [
      'DecimalDegrees<string>',
      'decimalDegrees',
      'coordinate-decimal',
    ];
    // Each row is a spelling and a value: a real record's, and values of
    // exactly 90, which may be either axis.
    final ambiguous = [
      for (final type in spellings) (type, '52.2705,-2.3570'),
      ('DecimalDegrees<string>', '90,-45'),
      ('DecimalDegrees<string>', '-45,-90'),
    ];
    for (final (type, location) in ambiguous) {
      test('that is "$location" under "$type" is location-valid, with '
          'axis_order_unknown and no geometry', () {
        final result = built({
          'srs': 'EPSG:4326',
          'location_type': type,
          'location': location,
        });

        expect(result['geometry'], null);
        expect(result['locationValid'], true);
        expect(locationIssues(result), [
          issue('axis_order_unknown', 'location'),
        ]);
        expectInvariants(result);
      });
    }

    test('of a real 0.1 record under "decimalDegrees" is location-valid, with '
        'axis_order_unknown and no geometry', () {
      final result = process(recordedItem('sepolia-v0.1-stray-spaces.json'));

      expect(result['base'], containsPair('location', '40.7128,-74.0060'));
      expect(result['geometry'], null);
      expect(result['locationValid'], true);
      expect(locationIssues(result), [issue('axis_order_unknown', 'location')]);
      expectInvariants(result);
    });

    // Values that are not a pair of degrees in either order. Each row is an
    // `srs` and a value: a real record's single number, and pairs whose
    // values are both above 90 or one above 180, which are range-checked
    // whatever the `srs` (D16).
    const unreadable = [
      ('EPSG:4326', '34.7415'),
      ('EPSG:2263', '200,10'),
      ('EPSG:2263', '100,120'),
    ];
    for (final (srs, location) in unreadable) {
      test('that is "$location" under $srs is not location-valid', () {
        final result = built({
          'srs': srs,
          'location_type': 'DecimalDegrees<string>',
          'location': location,
        });

        expect(result['geometry'], null);
        expect(result['locationValid'], false);
        expect(
          result['issues'],
          anyElement(equals(issue('invalid_location', 'location'))),
        );
        expectInvariants(result);
      });
    }
  });

  group('a real text pair held in bytes', () {
    // The 22 attestations on Sepolia's legacy schema `0xd928da08…` whose
    // `location` is `bytes`, each holding a text pair as UTF-8.
    final items = recordedPageItems(
      'sepolia-0xd928da08-page-1.json',
      '0xd928da08c10180b639e31c5f46acf4ea011d88ec7ac44bd95f32385e2d66032b',
    );

    // Each row is an attestation, the text its bytes hold, and the point it is
    // mapped to, longitude first.
    const mapped = [
      (
        '0x6d5c5bca2cad2e9b5bda9930864b67f6947cea431de8c437bd804ae730578cb7',
        '-106.487, 31.7483',
        (-106.487, 31.7483),
      ),
      (
        '0x607cfd3210d99c0df99f9381ef5d7532202e7b9302c923fc1abf4a4049a255e1',
        '38.8738,-106.0709',
        (-106.0709, 38.8738),
      ),
      (
        '0x863c6b49efac642bc4d14b4022bd9cd53a9acfb5630171f093793ebddef648e3',
        '0.0000,0.0000',
        (0.0, 0.0),
      ),
    ];
    for (final (uid, text, (x, y)) in mapped) {
      test('"$text" is decoded and mapped at ($x, $y)', () {
        final result = process(items[uid]!);

        expect(result['geometry'], {
          'type': 'Point',
          'coordinates': [x, y],
        });
        expect(result['locationValid'], true);
        expect(locationIssues(result), isEmpty);
        expectInvariants(result);
      });
    }

    test('"52.2705,-2.3570" under "DecimalDegrees" is decoded, and is '
        'location-valid with axis_order_unknown and no geometry', () {
      final result = process(
        items['0x64cd0524b3a51a36e6a7ac8aa8b63290d8d4434e1682fccb898dddb809870bd6']!,
      );

      expect(result['base'], containsPair('location_type', 'DecimalDegrees'));
      expect(result['geometry'], null);
      expect(result['locationValid'], true);
      expect(locationIssues(result), [issue('axis_order_unknown', 'location')]);
      expectInvariants(result);
    });

    test('"34.7415", a single number, is not location-valid', () {
      final result = process(
        items['0x75f093ced2363280a6484aed900d54124619370e3b4ea48662c103242c2b13b6']!,
      );

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(locationIssues(result), [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });

    test('both invariants hold on every record', () {
      expect(items, hasLength(22));
      for (final item in items.values) {
        expectInvariants(process(item));
      }
    });
  });

  group('a location held in bytes', () {
    // Built, never recorded: no real record holds anything but a text pair in
    // bytes.
    const schema =
        'string lp_version,string srs,string location_type,bytes location';
    Map<String, Object?> builtBytes(String type, List<int> location) =>
        process({
          'schema': schema,
          'data': encodeFields(schema, {
            ...compliantValues,
            'location_type': type,
            'location': location,
          }),
        });

    // Each row is a location type, the text the bytes hold, and its geometry.
    const held = [
      ('geojson-point', pointText, point),
      ('wkt', 'POINT(-122.4194 37.7749)', point),
    ];
    for (final (type, text, geometry) in held) {
      test('is decoded and read as "$type"', () {
        final result = builtBytes(type, utf8.encode(text));

        expect(result['geometry'], geometry);
        expect(result['locationValid'], true);
        expectInvariants(result);
      });
    }

    test('that hold no UTF-8 text is not location-valid', () {
      final result = builtBytes('address', [0xff, 0xfe]);

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(locationIssues(result), [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });
  });

  group('a location held in a string[]', () {
    // Built, never recorded, on the 0.2 schema string with `location` typed
    // `string[]`: real records of this form are on schemas whose recorded
    // pages the repo does not hold. Each value is a real one (rules-vs-data),
    // and every real record of this form is under `EPSG:4326`.
    const schema =
        'string lp_version,string srs,string location_type,string[] location';
    Map<String, Object?> builtArray(String type, List<String> location) =>
        process({
          'schema': schema,
          'data': encodeFields(schema, {
            ...compliantValues,
            'srs': 'EPSG:4326',
            'location_type': type,
            'location': location,
          }),
        });

    test('of two numbers under "coordinate-decimal/lon-lat" is read '
        'longitude first and mapped', () {
      final result = builtArray('coordinate-decimal/lon-lat', [
        '120.191495',
        '22.864153',
      ]);

      expect(result['geometry'], {
        'type': 'Point',
        'coordinates': [120.191495, 22.864153],
      });
      expect(result['locationValid'], true);
      // Longitude first under EPSG:4326 (D8).
      expect(locationIssues(result), [
        issue('axis_order_differs_from_srs', 'srs'),
      ]);
      expectInvariants(result);
    });

    // A string[] of any other length, or of other values, or under any other
    // type, is not location-valid (design §7.3). Each row is a location type
    // and a value.
    const rejected = [
      ('coordinate-decimal/lon-lat', ['120.191495', '22.864153', '0']),
      ('coordinate-decimal/lon-lat', ['east', 'north']),
      ('coordinate-decimal/lon-lat', ['120.191495', '1e1']),
      ('coordinate-decimal+lon-lat', ['120.191495', '22.864153']),
      ('address', ['1 Main Street']),
    ];
    for (final (type, location) in rejected) {
      test('of $location under "$type" is not location-valid', () {
        final result = builtArray(type, location);

        expect(result['geometry'], null);
        expect(result['locationValid'], false);
        expect(locationIssues(result), [issue('invalid_location', 'location')]);
        expectInvariants(result);
      });
    }
  });

  group('a scaledCoordinates location', () {
    // One object of whole numbers x, y and scale, in any key order. JSON has
    // one number type, so a whole number written with a fraction or an
    // exponent is the same integer. Each row is a value.
    const accepted = [
      '{"x":-1224194,"y":377749,"scale":10000}',
      '{"x":-1224194.0,"y":377749.0,"scale":10000.0}',
      '{"x":-1.224194E6,"y":3.77749E5,"scale":1E4}',
      '{"scale":10000,"y":377749,"x":-1224194.0}',
    ];
    for (final location in accepted) {
      test('that is $location is read as the point (x / scale, y / scale)', () {
        final result = built({
          'location_type': 'scaledCoordinates',
          'location': location,
        });

        expect(result['geometry'], point);
        expect(result['locationValid'], true);
        expect(result['compliant'], true);
        expect(result['issues'], isEmpty);
        expectInvariants(result);
      });
    }

    // Values that are not that object (D20), or whose point is out of the
    // range of degrees. Each row is a value.
    const rejected = [
      '{"x":-1224194,"y":377749,"scale":0}',
      '{"x":-1224194,"y":377749,"scale":-10000}',
      '{"x":-1224194.5,"y":377749,"scale":10000}',
      '{"x":"-1224194","y":377749,"scale":10000}',
      // Past the range of an integer: infinite, or too large to hold.
      '{"x":1e400,"y":377749,"scale":10000}',
      '{"x":2E20,"y":377749,"scale":1E20}',
      '{"x":-1224194,"y":377749}',
      '{"x":-2000000,"y":377749,"scale":10000}',
      '[-1224194,377749,10000]',
    ];
    for (final location in rejected) {
      test('that is $location is not location-valid', () {
        final result = built({
          'location_type': 'scaledCoordinates',
          'location': location,
        });

        expect(result['geometry'], null);
        expect(result['locationValid'], false);
        expect(locationIssues(result), [issue('invalid_location', 'location')]);
        expectInvariants(result);
      });
    }

    test('of a real record, a bare integer array, is not location-valid: the '
        'scale and order are not in the record (O4)', () {
      final item = recordedPageItems(
        'sepolia-0x5894dbce-page-1.json',
        '0x5894dbce58b99f80288b8a9e06bc4763d2df445b4c9e9f6ff302ab66aabec0fe',
      )['0xd13c90ad41311bc34fbb77fa4395aaae19451850fa3d1b66e6e60e4586fbd8b3']!;

      final result = process(item);

      expect(
        result['base'],
        containsPair('location', ['28377200', '81570700']),
      );
      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(locationIssues(result), [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });
  });

  group('an address location', () {
    test('of a real record is location-valid with no geometry', () {
      // On Sepolia's 0.2 schema, claiming `1.0.0`, under CRS84.
      final item = recordedPageItems(
        'sepolia-0x3902cc7b-page-1.json',
        '0x3902cc7b8e415eb1ed9ac496431c31c88023cdbde0821cbb81195a8bcf74fffd',
      )['0x9b3240668ff851a34391a25d9cf5623167db9e269df5c8c16566b90fa82f7a28']!;

      final result = process(item);

      expect(result['base'], containsPair('location_type', 'address'));
      expect(result['geometry'], null);
      expect(result['sourceSrid'], 4326);
      expect(result['locationValid'], true);
      expect(locationIssues(result), isEmpty);
      expectInvariants(result);
    });

    test('that is blank is not location-valid (D19)', () {
      final result = built({'location_type': 'address', 'location': ' \t '});

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(locationIssues(result), [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });
  });

  group('a location held in an EAS address field', () {
    test('is not location-valid, whatever its location type (design §7.3)', () {
      // Built, never recorded: the 0.2 schema with `location` typed `address`,
      // under the location type an address value would pass as text.
      const schema =
          'string lp_version,string srs,string location_type,address location';

      final result = process({
        'schema': schema,
        'data': encodeFields(schema, {
          ...compliantValues,
          'location_type': 'address',
          'location': '0x1C750011570f355B6e9074d9feA4D5a1a915B396',
        }),
      });

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(result['compliant'], false);
      expect(locationIssues(result), [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });
  });

  group('a location type that fixes an axis order other than the srs '
      'defines (D8)', () {
    // Each row is an `srs`, a location type and a value. The type's order is
    // used, and the record stays compliant.
    const differing = [
      ('EPSG:4326', 'geojson', pointText),
      ('EPSG:4326', 'coordinate-decimal+lon-lat', '[-122.4194, 37.7749]'),
      (crs84, 'coordinate-decimal+lat-lon', '[37.7749, -122.4194]'),
      // `x` is the longitude (D21).
      (
        'EPSG:4326',
        'scaledCoordinates',
        '{"x":-1224194,"y":377749,"scale":10000}',
      ),
    ];
    for (final (srs, type, location) in differing) {
      test('is "$type" under $srs, with axis_order_differs_from_srs', () {
        final result = built({
          'srs': srs,
          'location_type': type,
          'location': location,
        });

        expect(result['geometry'], point);
        expect(result['compliant'], true);
        expect(result['issues'], [issue('axis_order_differs_from_srs', 'srs')]);
        expectInvariants(result);
      });
    }
  });
}
