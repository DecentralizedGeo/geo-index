import 'package:test/test.dart';

import 'process_test.dart';

/// Built, never recorded: the recorded compliant 0.2.0 record with its `srs`
/// and its `location` replaced, under the bare location type `geojson`,
/// ABI-encoded onto the real 0.2 schema string, at that record's time. No real
/// attestation holds projected values or an `srs` off the supported SRS list.
Map<String, Object?> constructedItem(String srs, String location) => {
  'schema': v02Schema,
  'time': compliantTime,
  'data': encodeFields(v02Schema, {
    ...compliantValues,
    'srs': srs,
    'location_type': 'geojson',
    'location': location,
  }),
};

/// An issue as `process` returns it, about the `srs` unless [field] says
/// otherwise.
Map<String, Object?> issue(String code, {String field = 'srs'}) => {
  'code': code,
  'field': field,
  'detail': null,
};

/// A GeoJSON point, as a location is attested.
String point(num x, num y) => '{"type":"Point","coordinates":[$x,$y]}';

/// Matches a CRS84 point within a tenth of a millimetre of [lon] and [lat].
Map<String, Object?> pointNear(double lon, double lat) => {
  'type': 'Point',
  'coordinates': [closeTo(lon, 1e-9), closeTo(lat, 1e-9)],
};

void main() {
  group('process, by the srs', () {
    test('a real EPSG:3857 record over degree values is location-valid with '
        'srs_contradicts_values and no geometry', () {
      // A legacy record whose location type is the O4 spelling `Point`.
      final result = process(recordedItem('optimism-legacy-3857-point.json'));

      expect(result, {
        'base': {
          'lp_version': null,
          'srs': 'EPSG:3857',
          'location_type': 'Point',
          'location': '{"type":"Point","coordinates":[-71.098795,42.367141]}',
        },
        'eventTimestamp': '1760979433',
        'eventTime': 1760979433,
        'extras': {
          'recipeType': <Object?>[],
          'recipePayload': <Object?>[],
          'mediaType': <Object?>[],
          'mediaData': <Object?>[],
          'memo': 'Hello World!',
        },
        'geometry': null,
        'sourceSrid': 3857,
        'locationValid': true,
        'compliant': false,
        'issues': [
          {'code': 'srs_contradicts_values', 'field': 'srs', 'detail': null},
          {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
          // `Point` is in no listed version's registry (D23).
          {
            'code': 'location_type_not_in_registry',
            'field': 'location_type',
            'detail': null,
          },
        ],
      });
      expectInvariants(result);
    });

    test('a real record whose srs is WGS84 is read as WGS84 and mapped, and '
        'carries srs_not_an_identifier', () {
      final result = process(recordedItem('sepolia-legacy-wgs84-geojson.json'));

      expect(result, {
        'base': {
          'lp_version': null,
          'srs': 'WGS84',
          'location_type': 'geojson',
          'location': '{"type": "Point", "coordinates": [-122.084, 37.422]}',
        },
        'eventTimestamp': '1754671273437',
        'eventTime': 1754671273,
        'extras': {
          'recipeType': ['ProofMode'],
          'recipePayload': [''],
          'mediaType': ['image/jpeg'],
          'mediaData': ['sample_hash_placeholder'],
          'memo': 'EAS sample attestation - placeholder data',
        },
        'geometry': {
          'type': 'Point',
          'coordinates': [-122.084, 37.422],
        },
        'sourceSrid': 4326,
        'locationValid': true,
        'compliant': false,
        'issues': [
          {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
          // Not an identifier under any listed version (design §7.3).
          {'code': 'srs_not_an_identifier', 'field': 'srs', 'detail': null},
          {
            'code': 'event_timestamp_read_as_milliseconds',
            'field': 'event_timestamp',
            'detail': null,
          },
        ],
      });
      expectInvariants(result);
    });

    // Every accepted spelling (design §7.3): the EPSG forms, the CRS84 forms
    // and the two decided exceptions, `gps` and `WGS84`. Each row is an `srs`,
    // a point attested under it, and the SRID and CRS84 point it gives. The
    // CRS84 value expected of each projected point, here and in the tests
    // below, is PostGIS 3.5's ST_Transform of the same input to EPSG:4326.
    const berlin = (13.405, 52.52);
    const berlinMercator = (1492237.77, 6894699.8);
    const berlinMercatorCrs84 = (13.40499996331431, 52.51999999299012);
    const berlinUtm33 = (391780.0, 5820000.0);
    const berlinUtm33Crs84 = (13.405034402731731, 52.51935167563506);
    const onCentralMeridian = (500000.0, 5000000.0);
    const spellings = [
      ('http://www.opengis.net/def/crs/EPSG/0/4326', berlin, 4326, berlin),
      ('https://www.opengis.net/def/crs/EPSG/0/4326', berlin, 4326, berlin),
      ('urn:ogc:def:crs:EPSG::4326', berlin, 4326, berlin),
      ('EPSG:4326', berlin, 4326, berlin),
      ('gps', berlin, 4326, berlin),
      ('WGS84', berlin, 4326, berlin),
      ('http://www.opengis.net/def/crs/OGC/1.3/CRS84', berlin, 4326, berlin),
      ('urn:ogc:def:crs:OGC:1.3:CRS84', berlin, 4326, berlin),
      ('CRS:84', berlin, 4326, berlin),
      (
        'http://www.opengis.net/def/crs/EPSG/0/3857',
        berlinMercator,
        3857,
        berlinMercatorCrs84,
      ),
      (
        'https://www.opengis.net/def/crs/EPSG/0/3857',
        berlinMercator,
        3857,
        berlinMercatorCrs84,
      ),
      ('urn:ogc:def:crs:EPSG::3857', berlinMercator, 3857, berlinMercatorCrs84),
      ('EPSG:3857', berlinMercator, 3857, berlinMercatorCrs84),
      (
        'http://www.opengis.net/def/crs/EPSG/0/32633',
        berlinUtm33,
        32633,
        berlinUtm33Crs84,
      ),
      (
        'https://www.opengis.net/def/crs/EPSG/0/32633',
        berlinUtm33,
        32633,
        berlinUtm33Crs84,
      ),
      ('urn:ogc:def:crs:EPSG::32633', berlinUtm33, 32633, berlinUtm33Crs84),
      ('EPSG:32633', berlinUtm33, 32633, berlinUtm33Crs84),
      // The first and last zone of each hemisphere, by their central
      // meridians at 177°W and 177°E.
      ('EPSG:32601', onCentralMeridian, 32601, (-177.0, 45.153477183356024)),
      ('EPSG:32660', onCentralMeridian, 32660, (177.0, 45.153477183356024)),
      ('EPSG:32701', onCentralMeridian, 32701, (-177.0, -45.153477183356024)),
      ('EPSG:32760', onCentralMeridian, 32760, (177.0, -45.153477183356024)),
    ];
    for (final (srs, (x, y), srid, (lon, lat)) in spellings) {
      test('the srs $srs resolves to $srid and gives a CRS84 geometry', () {
        final result = process(constructedItem(srs, point(x, y)));

        expect(result['geometry'], pointNear(lon, lat));
        expect(result['sourceSrid'], srid);
        expect(result['locationValid'], true);
        // `gps` and `WGS84` carry a compliance issue about the `srs`; no
        // spelling carries one of the location pass's.
        for (final code in ['unsupported_srs', 'srs_contradicts_values']) {
          expect(
            result['issues'],
            isNot(anyElement(containsPair('code', code))),
          );
        }
        expectInvariants(result);
      });
    }

    test('Web Mercator metres under EPSG:3857 are transformed to CRS84', () {
      final result = process(
        constructedItem('EPSG:3857', point(1492237.77, 6894699.8)),
      );

      expect(
        result['geometry'],
        pointNear(13.40499996331431, 52.51999999299012),
      );
      expect(result['sourceSrid'], 3857);
      expect(result['locationValid'], true);
      expect(result['compliant'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });

    test('UTM metres under a northern WGS84 zone are transformed to CRS84', () {
      final result = process(
        constructedItem('EPSG:32633', point(391780, 5820000)),
      );

      expect(
        result['geometry'],
        pointNear(13.405034402731731, 52.51935167563506),
      );
      expect(result['sourceSrid'], 32633);
      expect(result['locationValid'], true);
      expect(result['compliant'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });

    test('UTM metres under a southern WGS84 zone are transformed to CRS84', () {
      final result = process(
        constructedItem('EPSG:32733', point(391780, 5820000)),
      );

      expect(
        result['geometry'],
        pointNear(13.771390226111333, -37.76092245731169),
      );
      expect(result['sourceSrid'], 32733);
      expect(result['locationValid'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });

    // A UTM position past its zone's edge can lie across the antimeridian.
    // Its longitude is wrapped into ±180, as PostGIS does.
    test('a point east of zone 60 comes out west of the antimeridian', () {
      final result = process(
        constructedItem('EPSG:32660', point(900000, 1000000)),
      );

      expect(
        result['geometry'],
        pointNear(-179.36284552195994, 9.028523410452053),
      );
      expectInvariants(result);
    });

    test('a point west of zone 1 comes out east of the antimeridian', () {
      final result = process(
        constructedItem('EPSG:32601', point(100000, 1000000)),
      );

      expect(
        result['geometry'],
        pointNear(179.36284552195988, 9.028523410452053),
      );
      expectInvariants(result);
    });

    test('each position of a line is transformed and wrapped alike, without '
        'its altitude', () {
      final result = process(
        constructedItem(
          'EPSG:32660',
          '{"type":"LineString","coordinates":'
              '[[500000,1000000,250],[900000,1000000,250]]}',
        ),
      );

      expect(result['geometry'], {
        'type': 'LineString',
        'coordinates': [
          [closeTo(177, 1e-9), closeTo(9.046562463768952, 1e-9)],
          [
            closeTo(-179.36284552195994, 1e-9),
            closeTo(9.028523410452053, 1e-9),
          ],
        ],
      });
      expectInvariants(result);
    });

    test('degree values under a UTM zone are location-valid with '
        'srs_contradicts_values and no geometry', () {
      final result = process(
        constructedItem('EPSG:32633', point(13.405, 52.52)),
      );

      expect(result['geometry'], null);
      expect(result['sourceSrid'], 32633);
      expect(result['locationValid'], true);
      expect(result['compliant'], true);
      expect(result['issues'], [issue('srs_contradicts_values')]);
      expectInvariants(result);
    });

    // Values count as degrees when every x is within ±180 and every y within
    // ±90, ends included. One value past either is read as metres.
    const degreeEdges = [
      ((180.0, 90.0), true),
      ((-180.0, -90.0), true),
      ((180.000001, 0.0), false),
      ((-180.000001, 0.0), false),
      ((0.0, 90.000001), false),
      ((0.0, -90.000001), false),
    ];
    for (final ((x, y), degrees) in degreeEdges) {
      test('($x, $y) under EPSG:3857 is read as '
          '${degrees ? 'degrees' : 'metres'}', () {
        final result = process(constructedItem('EPSG:3857', point(x, y)));

        expect(result['geometry'], degrees ? null : isNotNull);
        expect(
          result['issues'],
          degrees ? [issue('srs_contradicts_values')] : isEmpty,
        );
        expect(result['locationValid'], true);
        expectInvariants(result);
      });
    }

    // The bounds the rule set records for each projected system, ends
    // included: each row is an `srs`, a point attested under it, and whether
    // the point is within the system's bounds.
    const edge = 20037508.342789244;
    const bounds = [
      // Web Mercator: the projection's square.
      ('EPSG:3857', (edge, -edge), true),
      ('EPSG:3857', (-edge, edge), true),
      ('EPSG:3857', (20037508.35, 0.0), false),
      ('EPSG:3857', (-20037508.35, 0.0), false),
      ('EPSG:3857', (0.0, 20037508.35), false),
      ('EPSG:3857', (0.0, -20037508.35), false),
      // A northern UTM zone: eastings 0 to 1,000,000, northings 0 to 9,329,006.
      ('EPSG:32633', (0.0, 5000000.0), true),
      ('EPSG:32633', (-1.0, 5000000.0), false),
      ('EPSG:32633', (1000000.0, 5000000.0), true),
      ('EPSG:32633', (1000001.0, 5000000.0), false),
      ('EPSG:32633', (500000.0, 0.0), true),
      ('EPSG:32633', (500000.0, -1.0), false),
      ('EPSG:32633', (500000.0, 9329006.0), true),
      ('EPSG:32633', (500000.0, 9329007.0), false),
      // A southern UTM zone: northings 1,116,914 to 10,000,000.
      ('EPSG:32733', (0.0, 5000000.0), true),
      ('EPSG:32733', (-1.0, 5000000.0), false),
      ('EPSG:32733', (1000000.0, 5000000.0), true),
      ('EPSG:32733', (1000001.0, 5000000.0), false),
      ('EPSG:32733', (500000.0, 1116914.0), true),
      ('EPSG:32733', (500000.0, 1116913.0), false),
      ('EPSG:32733', (500000.0, 10000000.0), true),
      ('EPSG:32733', (500000.0, 10000001.0), false),
    ];
    for (final (srs, (x, y), within) in bounds) {
      test('($x, $y) under $srs is '
          '${within ? 'within' : 'out of'} bounds', () {
        final result = process(constructedItem(srs, point(x, y)));

        if (within) {
          expect(result['geometry'], isNotNull);
          expect(result['locationValid'], true);
          expect(result['issues'], isEmpty);
        } else {
          expect(result['geometry'], null);
          expect(result['locationValid'], false);
          expect(result['compliant'], false);
          expect(result['issues'], [
            issue('invalid_location', field: 'location'),
          ]);
        }
        expect(result['sourceSrid'], int.parse(srs.substring(5)));
        expectInvariants(result);
      });
    }

    // A readable EPSG code off the supported SRS list (the design's example).
    // The codes either side of each hemisphere's sixty UTM zones, and a
    // regional UTM zone (NAD83 zone 18N), are off the list too. Values under
    // such a code are not range-checked: the engine does not know its units.
    // An `srs` that cannot be read is in location_test.dart.
    for (final srs in [
      'EPSG:2263',
      'EPSG:32600',
      'EPSG:32661',
      'EPSG:32700',
      'EPSG:32761',
      'EPSG:26918',
    ]) {
      test('the unsupported SRS $srs leaves a record location-valid with '
          'unsupported_srs and no geometry', () {
        final result = process(constructedItem(srs, point(984000, 199000)));

        expect(result['geometry'], null);
        expect(result['sourceSrid'], null);
        expect(result['locationValid'], true);
        expect(result['issues'], anyElement(equals(issue('unsupported_srs'))));
        expectInvariants(result);
      });
    }
  });
}
