import 'package:test/test.dart';

import 'process_test.dart';

/// Built, never recorded: the recorded compliant 0.2.0 record with the base
/// fields in [changes] replaced, ABI-encoded onto the real 0.2 schema string,
/// at that record's time, and sent to `process`.
Map<String, Object?> built(Map<String, Object?> changes) => process({
  'schema': v02Schema,
  'time': compliantTime,
  'data': encodeFields(v02Schema, {...compliantValues, ...changes}),
});

/// An issue as `process` returns it.
Map<String, Object?> issue(String code, String field) => {
  'code': code,
  'field': field,
  'detail': null,
};

/// A result's issues but for those that affect `compliant`: what the location
/// pass found.
List<Object?> locationIssues(Map<String, Object?> result) {
  final compliance = complianceIssues(result);
  return [
    for (final issue in result['issues'] as List)
      if (!compliance.contains(issue)) issue,
  ];
}

const crs84 = 'http://www.opengis.net/def/crs/OGC/1.3/CRS84';

/// GeoJSON of each geometry kind, as a location is attested, and the same
/// geometry as `process` returns it.
const pointText = '{"type":"Point","coordinates":[-122.4194,37.7749]}';
const point = {
  'type': 'Point',
  'coordinates': [-122.4194, 37.7749],
};
const lineText =
    '{"type":"LineString","coordinates":[[-73.845978,40.970437],'
    '[-74.790802,40.845892]]}';
const line = {
  'type': 'LineString',
  'coordinates': [
    [-73.845978, 40.970437],
    [-74.790802, 40.845892],
  ],
};
const polygonText =
    '{"type":"Polygon","coordinates":[[[-122.42,37.77],[-122.41,37.77],'
    '[-122.41,37.78],[-122.42,37.77]]]}';
const polygon = {
  'type': 'Polygon',
  'coordinates': [
    [
      [-122.42, 37.77],
      [-122.41, 37.77],
      [-122.41, 37.78],
      [-122.42, 37.77],
    ],
  ],
};

/// A GeoJSON Feature around the point, as one real record holds one.
const featureText =
    '{"type":"Feature","geometry":$pointText,'
    '"properties":{"name":"Astral SDK Test - San Francisco"}}';

void main() {
  group('a GeoJSON location', () {
    // Every spelling the location pass reads as GeoJSON: the compliant types
    // (GLOSSARY.md, "Location type registry") and the O4 spellings real
    // records use (design §17), each with a value of the kind it names, that
    // geometry, and whether the spelling is a compliant location type.
    const readings = [
      ('geojson-line', lineText, line, true),
      ('geojson-polygon', polygonText, polygon, true),
      ('polygon', polygonText, polygon, true),
      ('line', lineText, line, true),
      ('LineString', lineText, line, false),
      ('GeoJSON:Point', pointText, point, false),
      ('geojson-point', pointText, point, true),
      ('point', pointText, point, true),
      ('geojson', pointText, point, true),
      ('geojson', lineText, line, true),
      ('geojson', polygonText, polygon, true),
      ('GeoJSON', pointText, point, false),
      ('geoJson', pointText, point, false),
      ('Point', pointText, point, false),
      ('Polygon', polygonText, polygon, false),
    ];
    for (final (type, location, geometry, compliant) in readings) {
      test('under the location type "$type" is mapped as a '
          '${geometry['type']}', () {
        final result = built({'location_type': type, 'location': location});

        expect(result['geometry'], geometry);
        expect(result['locationValid'], true);
        expect(result['compliant'], compliant);
        expect(
          result['issues'],
          compliant
              ? isEmpty
              : [issue('location_type_not_in_registry', 'location_type')],
        );
        expectInvariants(result);
      });
    }

    // A location type that names a geometry kind must hold that kind (O4):
    // each row is a spelling and a value of another kind.
    const mismatches = [
      ('Point', polygonText),
      ('geojson-point', lineText),
      ('GeoJSON:Point', polygonText),
      ('geojson-line', pointText),
      ('line', polygonText),
      ('LineString', pointText),
      ('geojson-polygon', pointText),
      ('polygon', lineText),
    ];
    for (final (type, location) in mismatches) {
      test('of another kind than the location type "$type" names is not '
          'location-valid', () {
        final result = built({'location_type': type, 'location': location});

        expect(result['geometry'], null);
        expect(result['locationValid'], false);
        expect(result['compliant'], false);
        expect(
          result['issues'],
          anyElement(equals(issue('invalid_location', 'location'))),
        );
        expectInvariants(result);
      });
    }

    // Values that are not a GeoJSON geometry of a kind the type reads (D15):
    // each row is a location type and a value.
    const malformed = [
      // The text five real records on Sepolia's 0.2 schema hold.
      ('geojson-point', 'test-location-1773585853748'),
      // A Point with no coordinates, none, one, and numbers written as text.
      ('geojson', '{"type":"Point"}'),
      ('geojson', '{"type":"Point","coordinates":[]}'),
      ('geojson', '{"type":"Point","coordinates":[-122.4194]}'),
      ('geojson', '{"type":"Point","coordinates":["-122.4194","37.7749"]}'),
      // A line with no position. One of a single position is in
      // test/engine/location.test.ts: `geobase` refuses it itself while
      // asserts are on, as they are here.
      ('geojson', '{"type":"LineString","coordinates":[]}'),
      // A ring that does not close, one of three positions, and no ring.
      (
        'geojson',
        '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,1]]]}',
      ),
      ('geojson', '{"type":"Polygon","coordinates":[[[0,0],[1,0],[0,0]]]}'),
      ('geojson', '{"type":"Polygon","coordinates":[]}'),
      // A closed exterior ring around a hole that does not close.
      (
        'geojson',
        '{"type":"Polygon","coordinates":[[[0,0],[9,0],[9,9],[0,0]],'
            '[[1,1],[2,1],[2,2],[1,2]]]}',
      ),
      // Bare `geojson` admits a Point, a LineString and a Polygon only.
      (
        'geojson',
        '{"type":"MultiPoint","coordinates":[[-122.4,37.7],[-122.5,37.8]]}',
      ),
      (
        'geojson',
        '{"type":"GeometryCollection","geometries":'
            '[{"type":"Point","coordinates":[-122.4,37.7]}]}',
      ),
      // A FeatureCollection, which one real record holds under this type.
      (
        'geojson-polygon',
        '{"type":"FeatureCollection","features":[{"type":"Feature",'
            '"properties":{},"geometry":{"coordinates":[[[34.3,1.04],'
            '[34.36,1.04],[34.36,1.08],[34.3,1.04]]],"type":"Polygon"}}]}',
      ),
      // A Feature with no geometry, and one around another kind than the
      // type names.
      ('geojson', '{"type":"Feature","geometry":null,"properties":{}}'),
      ('geojson-polygon', featureText),
      // JSON that is not an object.
      ('geojson', '[-122.4194,37.7749]'),
      ('geojson', '"-122.4194,37.7749"'),
      ('geojson', 'null'),
    ];
    for (final (type, location) in malformed) {
      test('that is $location under "$type" is not location-valid, with '
          'invalid_location and no geometry', () {
        final result = built({'location_type': type, 'location': location});

        expect(result['geometry'], null);
        expect(result['locationValid'], false);
        expect(result['compliant'], false);
        expect(locationIssues(result), [issue('invalid_location', 'location')]);
        expectInvariants(result);
      });
    }

    // The location is parsed whether or not its `srs` resolves: text that is
    // not JSON, and a Point with no coordinates.
    for (final location in [
      'test-location-1773585853748',
      '{"type":"Point","coordinates":[]}',
    ]) {
      test('that is $location is not location-valid under an srs that does '
          'not resolve either', () {
        final result = built({'srs': 'EPSG:2263', 'location': location});

        expect(result['geometry'], null);
        expect(result['locationValid'], false);
        expect(locationIssues(result), [
          issue('unsupported_srs', 'srs'),
          issue('invalid_location', 'location'),
        ]);
        expectInvariants(result);
      });
    }

    test('that is not text is not location-valid', () {
      // The 0.2 schema with `location` typed `string[]`, as a real legacy
      // schema types it.
      const schema =
          'string lp_version,string srs,string location_type,string[] location';

      final result = process({
        'schema': schema,
        'time': compliantTime,
        'data': encodeFields(schema, {
          ...compliantValues,
          'location_type': 'geojson',
          'location': ['-122.4194', '37.7749'],
        }),
      });

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(locationIssues(result), [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });

    test('that is a Feature is unwrapped to its geometry, and carries '
        'location_wrapped_in_feature', () {
      final result = built({
        'location_type': 'geojson',
        'location': featureText,
      });

      expect(result['geometry'], point);
      expect(result['locationValid'], true);
      expect(result['compliant'], false);
      expect(result['issues'], [
        issue('location_wrapped_in_feature', 'location'),
      ]);
      expectInvariants(result);
    });

    test('that is a Feature around a polygon under geojson-feature is '
        'unwrapped to the polygon', () {
      final result = built({
        'location_type': 'geojson-feature',
        'location': '{"type":"Feature","geometry":$polygonText}',
      });

      expect(result['geometry'], polygon);
      expect(result['locationValid'], true);
      expect(locationIssues(result), isEmpty);
      expect(
        result['issues'],
        anyElement(equals(issue('location_wrapped_in_feature', 'location'))),
      );
      expectInvariants(result);
    });

    test('of the real record under geojson-feature is unwrapped to its '
        'point', () {
      final result = process(recordedItem('celo-legacy-geojson-feature.json'));

      expect(
        (result['base'] as Map)['location'],
        '{"type":"Feature","geometry":{"type":"Point","coordinates":'
        '[-122.4194,37.7749]},"properties":{"name":"Astral SDK Test - San '
        'Francisco","description":"Testing chainId fix for issue #37"}}',
      );
      expect(result['geometry'], point);
      expect(result['locationValid'], true);
      expect(result['compliant'], false);
      // A legacy record: no version field, and a location type no listed
      // version's registry has.
      expect(result['issues'], [
        issue('location_wrapped_in_feature', 'location'),
        issue('axis_order_differs_from_srs', 'srs'),
        issue('missing_base_field', 'lp_version'),
        issue('location_type_not_in_registry', 'location_type'),
      ]);
      expectInvariants(result);
    });

    test('that is a polygon with altitudes is mapped without them', () {
      final result = built({
        'location_type': 'geojson-polygon',
        'location':
            '{"type":"Polygon","coordinates":[[[-122.42,37.77,5],'
            '[-122.41,37.77,6],[-122.41,37.78,7],[-122.42,37.77,5]]]}',
      });

      expect(result['geometry'], polygon);
      expect(result['locationValid'], true);
      expectInvariants(result);
    });

    test('with an altitude is mapped without it', () {
      // RFC 7946 allows a third number, the altitude. The geometry is on the
      // WGS84 globe, in two dimensions.
      final result = built({
        'location': '{"type":"Point","coordinates":[-122.4194,37.7749,15.5]}',
      });

      expect(result['geometry'], point);
      expect(result['locationValid'], true);
      expect(result['compliant'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });
  });

  // The range check (design §7.3): degrees are within ±180 of longitude and
  // ±90 of latitude, ends included.
  group('the range check on a GeoJSON location', () {
    /// A GeoJSON point, as a location is attested.
    String pointAt(num x, num y) => '{"type":"Point","coordinates":[$x,$y]}';

    // Each row is an `srs`, a point attested under it, longitude first as
    // GeoJSON always is, and whether it is in range.
    const ranges = [
      (crs84, (180.000001, 0.0), false),
      (crs84, (-180.000001, 0.0), false),
      (crs84, (0.0, 90.000001), false),
      (crs84, (0.0, -90.000001), false),
      (crs84, (180.0, 90.0), true),
      (crs84, (-180.0, -90.0), true),
      // GeoJSON is longitude first under EPSG:4326 too, so a latitude written
      // first is out of range. `gps` and `WGS84` are read as degrees.
      ('EPSG:4326', (37.7749, -122.4194), false),
      ('EPSG:4326', (-122.4194, 37.7749), true),
      ('gps', (37.7749, -122.4194), false),
      ('WGS84', (37.7749, -122.4194), false),
    ];
    for (final (srs, (x, y), inRange) in ranges) {
      test('finds ($x, $y) under $srs '
          '${inRange ? 'in range' : 'out of range'}', () {
        final result = built({'srs': srs, 'location': pointAt(x, y)});
        // GeoJSON, longitude first, under an EPSG:4326 identifier (D8).
        final axisOrder = [
          if (srs == 'EPSG:4326') issue('axis_order_differs_from_srs', 'srs'),
        ];

        expect(result['locationValid'], inRange);
        if (inRange) {
          expect(result['geometry'], {
            'type': 'Point',
            'coordinates': [x, y],
          });
          expect(result['issues'], axisOrder);
        } else {
          expect(result['geometry'], null);
          expect(locationIssues(result), [
            issue('invalid_location', 'location'),
            ...axisOrder,
          ]);
        }
        expectInvariants(result);
      });
    }

    // An `srs` no EPSG code or CRS84 form can be taken from: its values are
    // read as degrees, only to check their range.
    const unreadable = [
      'NAD83 / New York Long Island (ftUS)',
      // An unknown URI, and text that ends in a number but is no EPSG form.
      'http://example.org/crs/my-grid',
      'NAD83 UTM zone 18',
    ];
    for (final srs in unreadable) {
      test('finds values out of the range of degrees under the unreadable '
          'srs "$srs" not location-valid', () {
        final result = built({'srs': srs, 'location': pointAt(984000, 199000)});

        expect(result['geometry'], null);
        expect(result['sourceSrid'], null);
        expect(result['locationValid'], false);
        expect(locationIssues(result), [
          issue('unsupported_srs', 'srs'),
          issue('invalid_location', 'location'),
        ]);
        expectInvariants(result);
      });

      test('finds degrees under the unreadable srs "$srs" location-valid, '
          'with no geometry', () {
        final result = built({'srs': srs, 'location': pointAt(-73.9, 40.7)});

        expect(result['geometry'], null);
        expect(result['sourceSrid'], null);
        expect(result['locationValid'], true);
        expect(locationIssues(result), [issue('unsupported_srs', 'srs')]);
        expectInvariants(result);
      });
    }

    test('reads values under an srs that is not text as degrees', () {
      // The 0.2 schema with `srs` typed `bool`.
      const schema =
          'string lp_version,bool srs,string location_type,string location';

      final result = process({
        'schema': schema,
        'time': compliantTime,
        'data': encodeFields(schema, {
          ...compliantValues,
          'srs': true,
          'location': pointAt(984000, 199000),
        }),
      });

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(locationIssues(result), [
        issue('unsupported_srs', 'srs'),
        issue('invalid_location', 'location'),
      ]);
      expectInvariants(result);
    });

    // A readable EPSG code off the supported SRS list, in each form but the
    // shorthand, which srs_test.dart covers: values under it are not
    // range-checked, since the engine does not know its units.
    const offTheList = [
      'http://www.opengis.net/def/crs/EPSG/0/2263',
      'https://www.opengis.net/def/crs/EPSG/0/2263',
      'urn:ogc:def:crs:EPSG::2263',
    ];
    for (final srs in offTheList) {
      test('does not check values under $srs, a code off the supported SRS '
          'list', () {
        final result = built({'srs': srs, 'location': pointAt(984000, 199000)});

        expect(result['geometry'], null);
        expect(result['sourceSrid'], null);
        expect(result['locationValid'], true);
        expect(locationIssues(result), [issue('unsupported_srs', 'srs')]);
        expectInvariants(result);
      });
    }

    test('finds a line with one position out of range not location-valid', () {
      final result = built({
        'location_type': 'geojson-line',
        'location':
            '{"type":"LineString","coordinates":[[-73.8,40.9],[-73.8,90.5]]}',
      });

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(result['issues'], [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });
  });

  group('a WKT location', () {
    // Each geometry kind (D18), under CRS84, whose first axis is longitude:
    // each row is a value and its geometry.
    const kinds = [
      ('POINT(-122.4194 37.7749)', point),
      ('LINESTRING(-73.845978 40.970437, -74.790802 40.845892)', line),
      (
        'POLYGON((-122.42 37.77, -122.41 37.77, -122.41 37.78, -122.42 37.77))',
        polygon,
      ),
    ];
    // WKT written other ways the index reads, each with its geometry.
    const forms = [
      // A keyword in lower case, and blank space where WKT allows it.
      ('point(-122.4194 37.7749)', point),
      ('  POINT ( -122.4194  37.7749 )  ', point),
      ('POINT(-122.4194 +37.7749)', point),
      // A polygon with a hole.
      (
        'POLYGON((0 0, 9 0, 9 9, 0 0), (1 1, 2 1, 2 2, 1 1))',
        {
          'type': 'Polygon',
          'coordinates': [
            [
              [0, 0],
              [9, 0],
              [9, 9],
              [0, 0],
            ],
            [
              [1, 1],
              [2, 1],
              [2, 2],
              [1, 1],
            ],
          ],
        },
      ),
      // A number with an exponent.
      ('POINT(-1.224194e2 3.77749E1)', point),
      // A number with no digit before its decimal point, or none after it.
      (
        'POINT(-.5 5.)',
        {
          'type': 'Point',
          'coordinates': [-0.5, 5],
        },
      ),
      // A third number, the altitude, which is left out of the geometry.
      ('POINT(-122.4194 37.7749 15.5)', point),
      ('POINT Z (-122.4194 37.7749 15.5)', point),
      ('LINESTRING Z (-73.845978 40.970437 9, -74.790802 40.845892 8)', line),
      (
        'POLYGON Z ((-122.42 37.77 1, -122.41 37.77 1, -122.41 37.78 1, -122.42 37.77 1))',
        polygon,
      ),
    ];
    for (final (location, geometry) in [...kinds, ...forms]) {
      test('that is $location under CRS84 is mapped as a '
          '${geometry['type']}', () {
        final result = built({'location_type': 'wkt', 'location': location});

        expect(result['geometry'], geometry);
        expect(result['locationValid'], true);
        expect(result['compliant'], true);
        expect(result['issues'], isEmpty);
        expectInvariants(result);
      });
    }

    // The axis order of `wkt` comes from the `srs` (design §7.3, "Axis
    // order"): each row is an `srs`, a value written in that order, and the
    // geometry, which is longitude first whatever the `srs`.
    const latitudeFirst = 'POINT(37.7749 -122.4194)';
    const longitudeFirst = 'POINT(-122.4194 37.7749)';
    const orders = [
      // An EPSG:4326 identifier, in any form: latitude first.
      ('EPSG:4326', latitudeFirst, point),
      ('http://www.opengis.net/def/crs/EPSG/0/4326', latitudeFirst, point),
      ('https://www.opengis.net/def/crs/EPSG/0/4326', latitudeFirst, point),
      ('urn:ogc:def:crs:EPSG::4326', latitudeFirst, point),
      // `gps` and `WGS84`: latitude first, the most common form.
      ('gps', latitudeFirst, point),
      ('WGS84', latitudeFirst, point),
      // CRS84, in any form: longitude first.
      (crs84, longitudeFirst, point),
      ('urn:ogc:def:crs:OGC:1.3:CRS84', longitudeFirst, point),
      ('CRS:84', longitudeFirst, point),
      (
        'EPSG:4326',
        'LINESTRING(40.970437 -73.845978, 40.845892 -74.790802)',
        line,
      ),
      (
        'EPSG:4326',
        'POLYGON((37.77 -122.42, 37.77 -122.41, 37.78 -122.41, 37.77 -122.42))',
        polygon,
      ),
    ];
    for (final (srs, location, geometry) in orders) {
      test('that is $location under $srs is mapped longitude first', () {
        final result = built({
          'srs': srs,
          'location_type': 'wkt',
          'location': location,
        });

        expect(result['geometry'], geometry);
        expect(result['locationValid'], true);
        expectInvariants(result);
      });
    }

    test('written longitude first under EPSG:4326 is read latitude first, '
        'and is out of range', () {
      // The design's example: a latitude of -122.4.
      final result = built({
        'srs': 'EPSG:4326',
        'location_type': 'wkt',
        'location': 'POINT(-122.4 37.7)',
      });

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(result['issues'], [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });

    // Under an `srs` that cannot be read, a value is read latitude first, to
    // check its range: each row is a value and whether it is in range.
    const unreadable = [('POINT(50 100)', true), ('POINT(100 50)', false)];
    for (final (location, inRange) in unreadable) {
      test('that is $location under an srs that cannot be read is '
          '${inRange ? 'in range' : 'out of range'}', () {
        final result = built({
          'srs': 'WGS 84 (lat/long)',
          'location_type': 'wkt',
          'location': location,
        });

        expect(result['geometry'], null);
        expect(result['locationValid'], inRange);
        expect(locationIssues(result), [
          issue('unsupported_srs', 'srs'),
          if (!inRange) issue('invalid_location', 'location'),
        ]);
        expectInvariants(result);
      });
    }

    test('in Web Mercator metres under EPSG:3857 is read x then y and '
        'transformed', () {
      final result = built({
        'srs': 'EPSG:3857',
        'location_type': 'wkt',
        'location': 'POINT(1492237.77 6894699.8)',
      });

      // PostGIS 3.5's ST_Transform of the same point to EPSG:4326.
      expect(result['geometry'], {
        'type': 'Point',
        'coordinates': [
          closeTo(13.40499996331431, 1e-9),
          closeTo(52.51999999299012, 1e-9),
        ],
      });
      expect(result['sourceSrid'], 3857);
      expect(result['locationValid'], true);
      expect(result['issues'], isEmpty);
      expectInvariants(result);
    });

    test('under an EPSG code off the supported SRS list is not range-checked, '
        'and gets no geometry', () {
      final result = built({
        'srs': 'EPSG:2263',
        'location_type': 'wkt',
        'location': 'POINT(984000 199000)',
      });

      expect(result['geometry'], null);
      expect(result['locationValid'], true);
      expect(locationIssues(result), [issue('unsupported_srs', 'srs')]);
      expectInvariants(result);
    });

    // Values that are not WKT of a kind the index maps (D18).
    const malformed = [
      // EWKT, which carries its own SRID.
      'SRID=4326;POINT(-122.4194 37.7749)',
      'POINT EMPTY',
      // Parentheses a position does not take, and rings with no comma between.
      'POINT((-122.4194 37.7749))',
      'LINESTRING((-73.845978 40.970437),(-74.790802 40.845892))',
      'POLYGON((0 0, 9 0, 9 9, 0 0) (1 1, 2 1, 2 2, 1 1))',
      // Text after the geometry's last parenthesis.
      'POLYGON((0 0, 9 0, 9 9, 0 0)) junk)',
      // Kinds the index does not map, and a measure.
      'MULTIPOINT((-122.4194 37.7749))',
      'GEOMETRYCOLLECTION(POINT(-122.4194 37.7749))',
      'POINT M (-122.4194 37.7749 3)',
      'POINT ZM (-122.4194 37.7749 15.5 3)',
      // An altitude the tag does not announce, or announces and lacks.
      'LINESTRING(-73.845978 40.970437, -74.790802 40.845892 8)',
      'POINT Z (-122.4194 37.7749)',
      // A ring that does not close, one of three positions, and no ring.
      'POLYGON((0 0, 9 0, 9 9, 0 9))',
      'POLYGON((0 0, 9 0, 0 0))',
      'POLYGON EMPTY',
      'POLYGON(())',
      // Text that is not WKT.
      'POINT(-122.4194, 37.7749)',
      'POINT(-122.4194 37.7749',
      'POINT(west north)',
      '-122.4194 37.7749',
      '',
      pointText,
    ];
    for (final location in malformed) {
      test('that is "$location" is not location-valid, with invalid_location '
          'and no geometry', () {
        final result = built({'location_type': 'wkt', 'location': location});

        expect(result['geometry'], null);
        expect(result['locationValid'], false);
        expect(result['compliant'], false);
        expect(result['issues'], [issue('invalid_location', 'location')]);
        expectInvariants(result);
      });
    }

    // The location type is compared without regard to case (O4).
    for (final type in ['WKT', 'Wkt']) {
      test('under the location type "$type" is read as WKT', () {
        final result = built({
          'location_type': type,
          'location': 'POINT(-122.4194 37.7749)',
        });

        expect(result['geometry'], point);
        expect(result['locationValid'], true);
        expect(result['compliant'], false);
        expect(result['issues'], [
          issue('location_type_not_in_registry', 'location_type'),
        ]);
        expectInvariants(result);
      });
    }

    test('that is not text is not location-valid', () {
      // The 0.2 schema with `location` typed `string[]`.
      const schema =
          'string lp_version,string srs,string location_type,string[] location';

      final result = process({
        'schema': schema,
        'time': compliantTime,
        'data': encodeFields(schema, {
          ...compliantValues,
          'location_type': 'wkt',
          'location': ['-122.4194', '37.7749'],
        }),
      });

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(locationIssues(result), [issue('invalid_location', 'location')]);
      expectInvariants(result);
    });
  });

  // Recorded attestations (fixtures README, "Single attestations"): a line and
  // a polygon, and two locations that are not what their type names.
  group('a real record', () {
    // The two recorded pages the service tests sync for #17 (fixtures README,
    // "Recorded pages"): GeoJSON that is not GeoJSON, `address` locations and
    // a `1.0.0` claim on one; the one real line, EPSG:3857 points and polygons
    // and lat-lon text pairs on the other. Few of these attestations are in
    // the rules-vs-data sample.
    for (final (page, schemaUid, count) in [
      (
        'sepolia-0x3902cc7b-page-1.json',
        '0x3902cc7b8e415eb1ed9ac496431c31c88023cdbde0821cbb81195a8bcf74fffd',
        24,
      ),
      (
        'sepolia-legacy-after-0xd8282b9d.json',
        '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2',
        30,
      ),
    ]) {
      test('both invariants hold on every attestation of $page', () {
        final items = recordedPageItems(page, schemaUid);

        expect(items, hasLength(count));
        for (final item in items.values) {
          expectInvariants(process(item));
        }
      });
    }

    test('whose location is a LineString under "LineString" is mapped as a '
        'line', () {
      final result = process(recordedItem('sepolia-legacy-linestring.json'));

      expect(result['base'], {
        'lp_version': null,
        'srs': 'EPSG:4326',
        'location_type': 'LineString',
        'location': lineText,
      });
      expect(result['geometry'], line);
      expect(result['sourceSrid'], 4326);
      expect(result['locationValid'], true);
      expect(result['compliant'], false);
      // A legacy record: no version field, and `LineString` is a reading for
      // geometry only, in no listed version's registry. GeoJSON is longitude
      // first under EPSG:4326 (D8).
      expect(result['issues'], [
        issue('axis_order_differs_from_srs', 'srs'),
        issue('missing_base_field', 'lp_version'),
        issue('location_type_not_in_registry', 'location_type'),
      ]);
      expectInvariants(result);
    });

    test('claiming 0.2 whose location is a Polygon under "polygon" is mapped '
        'as a polygon, and is compliant', () {
      final result = process(recordedItem('base-sepolia-v0.2-polygon.json'));

      expect(result['base'], {
        'lp_version': '0.2',
        'srs': 'EPSG:4326',
        'location_type': 'polygon',
        'location':
            '{"type":"Polygon","coordinates":[[[-122.5108,37.7694],'
            '[-122.4534,37.7694],[-122.4534,37.7849],[-122.5108,37.7849],'
            '[-122.5108,37.7694]]]}',
      });
      expect(result['geometry'], {
        'type': 'Polygon',
        'coordinates': [
          [
            [-122.5108, 37.7694],
            [-122.4534, 37.7694],
            [-122.4534, 37.7849],
            [-122.5108, 37.7849],
            [-122.5108, 37.7694],
          ],
        ],
      });
      expect(result['sourceSrid'], 4326);
      expect(result['locationValid'], true);
      expect(result['compliant'], true);
      // GeoJSON is longitude first under EPSG:4326 (D8).
      expect(result['issues'], [issue('axis_order_differs_from_srs', 'srs')]);
      expectInvariants(result);
    });

    test('whose location under "geojson-point" is not GeoJSON is not '
        'location-valid, with invalid_location and no geometry', () {
      final result = process(
        recordedItem('sepolia-v0.2-point-not-geojson.json'),
      );

      expect(result['base'], {
        'lp_version': '1.0.0',
        'srs': crs84,
        'location_type': 'geojson-point',
        'location': 'test-location-1773585853748',
      });
      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(result['compliant'], false);
      // Its version is not listed, and no listed version takes a
      // `geojson-point` that is not JSON text.
      expect(result['issues'], [
        issue('invalid_location', 'location'),
        issue('unknown_lp_version', 'lp_version'),
        issue('location_not_json_text', 'location'),
      ]);
      expectInvariants(result);
    });

    test('whose location under "geojson-polygon" is a FeatureCollection is '
        'not location-valid', () {
      final result = process(
        recordedItem('sepolia-0x935eea8a-feature-collection.json'),
      );

      expect(
        (result['base'] as Map)['location'],
        startsWith('{"type":"FeatureCollection","features":[{"type":"Feature"'),
      );
      expect((result['base'] as Map)['location_type'], 'geojson-polygon');
      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(result['compliant'], false);
      expect(result['issues'], [
        issue('invalid_location', 'location'),
        issue('missing_base_field', 'lp_version'),
      ]);
      expectInvariants(result);
    });
  });
}
