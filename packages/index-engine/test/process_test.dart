import 'dart:convert';
import 'dart:io';

import 'package:index_engine/index_engine.dart';
import 'package:test/test.dart';

/// A `process` item from an attestation recorded from EAS Scan in the repo's
/// shared fixtures: its schema string and its ABI data. An offchain
/// attestation's data is its signed package, whose ABI data is in
/// `sig.message.data`.
Map<String, Object?> recordedItem(String name) {
  final body = jsonDecode(
    File('../../test/fixtures/eas-scan/$name').readAsStringSync(),
  );
  final attestation = body['data']['attestation'] as Map<String, Object?>;
  final data = attestation['data'] as String;
  return {
    'schema': (attestation['schema'] as Map<String, Object?>)['schema'],
    'data': data.startsWith('{')
        ? jsonDecode(data)['sig']['message']['data']
        : data,
  };
}

/// Sends one item to `process` and returns its result.
Map<String, Object?> process(Map<String, Object?> item) {
  final response = handle({
    'id': 'p1',
    'cmd': 'process',
    'input': {
      'items': [item],
    },
  });
  expect(response['id'], 'p1');
  expect(response['ok'], true, reason: '$response');
  final results =
      (response['result'] as Map<String, Object?>)['results'] as List;
  expect(results, hasLength(1));
  return results.single as Map<String, Object?>;
}

/// The two invariants, against the issue lookup table `info` serves: a
/// compliant record is location-valid, and every false flag is explained by an
/// issue.
void expectInvariants(Map<String, Object?> result) {
  final info =
      handle({'id': 'i', 'cmd': 'info', 'input': {}})['result']
          as Map<String, Object?>;
  final affects = {
    for (final kind in info['issues'] as List)
      (kind as Map)['code']: kind['affects'],
  };
  final codes = [
    for (final issue in result['issues'] as List) (issue as Map)['code'],
  ];
  for (final code in codes) {
    expect(affects, contains(code), reason: 'issue $code is not in the table');
  }
  if (result['compliant'] == true) {
    expect(result['locationValid'], true, reason: 'compliant implies valid');
  }
  if (result['locationValid'] == false) {
    expect(
      codes.where((code) => affects[code] == 'location_valid'),
      isNotEmpty,
      reason: 'not location-valid, and no issue says why',
    );
  } else if (result['compliant'] == false) {
    expect(
      codes.where((code) => affects[code] == 'compliant'),
      isNotEmpty,
      reason: 'location-valid but not compliant, and no issue says why',
    );
  }
}

/// Every recorded attestation the engine tests use.
const fixtures = [
  'base-sepolia-proofmode-offchain.json',
  'base-sepolia-proofmode-offchain-shifted.json',
  'sepolia-v0.2.0-geojson-point.json',
  'base-sepolia-v0.2-point.json',
  'sepolia-legacy-geojson.json',
  // A compliant version over a location the location pass does not read.
  'base-sepolia-v0.2-polygon.json',
];

void main() {
  group('process', () {
    test('both invariants hold on every fixture', () {
      for (final name in fixtures) {
        expectInvariants(process(recordedItem(name)));
      }
    });

    test(
      'the ProofMode reference fixture decodes to a CRS84 point, location-valid but '
      'not compliant under its unlisted version',
      () {
        final result = process(
          recordedItem('base-sepolia-proofmode-offchain.json'),
        );

        expect(result, {
          'base': {
            'lp_version': '1.0.0',
            'srs': 'urn:ogc:def:crs:EPSG::4326',
            'location_type': 'geojson',
            'location':
                '{"type":"Point","coordinates":[-122.084,37.421998333333335]}',
          },
          'geometry': {
            'type': 'Point',
            'coordinates': [-122.084, 37.421998333333335],
          },
          'sourceSrid': 4326,
          'locationValid': true,
          'compliant': false,
          'issues': [
            {
              'code': 'unknown_lp_version',
              'field': 'lp_version',
              'detail': null,
            },
          ],
        });
      },
    );

    test('a ProofMode record whose location type holds the location is not '
        'location-valid, and each false flag has its issue', () {
      // ProofMode wrote the GeoJSON into location_type and the event timestamp
      // into location.
      final result = process(
        recordedItem('base-sepolia-proofmode-offchain-shifted.json'),
      );

      expect(result['geometry'], null);
      expect(result['locationValid'], false);
      expect(result['compliant'], false);
      expect(result['issues'], [
        {
          'code': 'unrecognised_location_type',
          'field': 'location_type',
          'detail': null,
        },
        {'code': 'unknown_lp_version', 'field': 'lp_version', 'detail': null},
      ]);
    });

    test('a 0.2.0 record with a GeoJSON point under CRS84 is compliant', () {
      final result = process(recordedItem('sepolia-v0.2.0-geojson-point.json'));

      expect(result, {
        'base': {
          'lp_version': '0.2.0',
          'srs': 'http://www.opengis.net/def/crs/OGC/1.3/CRS84',
          'location_type': 'geojson-point',
          'location': '{"type":"Point","coordinates":[-122.4194,37.7749]}',
        },
        'geometry': {
          'type': 'Point',
          'coordinates': [-122.4194, 37.7749],
        },
        'sourceSrid': 4326,
        'locationValid': true,
        'compliant': true,
        'issues': <Object?>[],
      });
    });

    test('a record claiming 0.2, the other written form of 0.2.0, with a point '
        'under EPSG:4326 is compliant', () {
      final result = process(recordedItem('base-sepolia-v0.2-point.json'));

      expect(result, {
        'base': {
          'lp_version': '0.2',
          'srs': 'EPSG:4326',
          'location_type': 'point',
          'location': '{"type":"Point","coordinates":[-122.4194,37.7749]}',
        },
        'geometry': {
          'type': 'Point',
          'coordinates': [-122.4194, 37.7749],
        },
        'sourceSrid': 4326,
        'locationValid': true,
        'compliant': true,
        'issues': <Object?>[],
      });
    });

    test('a legacy record has no version field, so it is location-valid but '
        'misses a base field', () {
      final result = process(recordedItem('sepolia-legacy-geojson.json'));

      expect(result, {
        'base': {
          'lp_version': null,
          'srs': 'EPSG:4326',
          'location_type': 'geojson',
          'location': '{"type":"Point","coordinates":[-0.1278,51.5074]}',
        },
        'geometry': {
          'type': 'Point',
          'coordinates': [-0.1278, 51.5074],
        },
        'sourceSrid': 4326,
        'locationValid': true,
        'compliant': false,
        'issues': [
          {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
        ],
      });
    });

    test('an item the engine faults on gets an error entry, and the rest of '
        'its batch their results', () {
      // An offchain attestation's data as EAS Scan returns it: its signed
      // package, which this engine cannot read.
      final offchain =
          jsonDecode(
                File(
                  '../../test/fixtures/eas-scan/base-sepolia-proofmode-offchain.json',
                ).readAsStringSync(),
              )['data']['attestation']
              as Map<String, Object?>;
      final response = handle({
        'id': 'p2',
        'cmd': 'process',
        'input': {
          'items': [
            {
              'schema': (offchain['schema'] as Map<String, Object?>)['schema'],
              'data': offchain['data'],
            },
            recordedItem('sepolia-legacy-geojson.json'),
          ],
        },
      });

      expect(response['ok'], true, reason: '$response');
      final results =
          (response['result'] as Map<String, Object?>)['results'] as List;
      expect(results, [
        {
          'error': {'code': 'LP_ENGINE_FAULT', 'message': isA<String>()},
        },
        process(recordedItem('sepolia-legacy-geojson.json')),
      ]);
    });
  });
}
