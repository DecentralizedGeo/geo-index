import 'dart:convert';
import 'dart:io';

import 'package:blockchain_utils/blockchain_utils.dart';
import 'package:index_engine/index_engine.dart';
import 'package:location_protocol/location_protocol.dart';
import 'package:test/test.dart';

/// A `process` item from an attestation recorded from EAS Scan in the repo's
/// shared fixtures: its schema string and its data as received. An offchain
/// attestation's data is its signed package.
Map<String, Object?> recordedItem(String name) {
  final body = jsonDecode(
    File('../../test/fixtures/eas-scan/$name').readAsStringSync(),
  );
  final attestation = body['data']['attestation'] as Map<String, Object?>;
  return {
    'schema': (attestation['schema'] as Map<String, Object?>)['schema'],
    'data': attestation['data'],
  };
}

/// An item's ABI data: its data, or a signed package's `sig.message.data`.
String abiData(Map<String, Object?> item) {
  final data = item['data'] as String;
  return data.startsWith('{')
      ? jsonDecode(data)['sig']['message']['data']
      : data;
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

/// Encodes a 0.2-schema record's base fields and extras with
/// `location_protocol`'s `AbiEncoder`, the way an attester's tools write them.
String encode(String schema, Map<String, Object?> base, Map extras) {
  final fields = [
    for (final field in schema.split(',').skip(4))
      SchemaField(type: field.split(' ').first, name: field.split(' ').last),
  ];
  final bytes = AbiEncoder.encode(
    schema: SchemaDefinition(fields: fields),
    lpPayload: LPPayload(
      lpVersion: base['lp_version'] as String,
      srs: base['srs'] as String,
      locationType: base['location_type'] as String,
      location: base['location'],
      validateLocation: false,
    ),
    userData: {
      for (final field in fields)
        field.name: encoderValue(field.type, extras[field.name]),
    },
  );
  return '0x${BytesUtils.toHexString(bytes)}';
}

/// A JSON-safe value as `AbiEncoder` takes it: integers as `BigInt`.
Object? encoderValue(String type, Object? value) => switch (value) {
  List() => [
    for (final element in value)
      encoderValue(type.substring(0, type.lastIndexOf('[')), element),
  ],
  String() when type.startsWith('uint') || type.startsWith('int') =>
    BigInt.parse(value),
  _ => value,
};

/// Every recorded attestation the engine tests use.
const fixtures = [
  'base-sepolia-proofmode-offchain.json',
  'base-sepolia-proofmode-offchain-shifted.json',
  'sepolia-legacy-offchain-v1.json',
  'sepolia-v0.2.0-geojson-point.json',
  'base-sepolia-v0.2-point.json',
  'sepolia-legacy-geojson.json',
  // A compliant version over a location the location pass does not read.
  'base-sepolia-v0.2-polygon.json',
  'base-legacy-undecodable-short.json',
  'base-sepolia-legacy-undecodable.json',
  'sepolia-v0.1-stray-spaces.json',
];

void main() {
  group('process', () {
    test('both invariants hold on every fixture', () {
      for (final name in fixtures) {
        expectInvariants(process(recordedItem(name)));
      }
    });

    test('the ProofMode reference fixture decodes to a CRS84 point with its other '
        'fields as extras, location-valid but not compliant under its unlisted '
        'version', () {
      final item = recordedItem('base-sepolia-proofmode-offchain.json');

      final result = process(item);

      expect(result, {
        'base': {
          'lp_version': '1.0.0',
          'srs': 'urn:ogc:def:crs:EPSG::4326',
          'location_type': 'geojson',
          'location':
              '{"type":"Point","coordinates":[-122.084,37.421998333333335]}',
        },
        'extras': {
          'event_timestamp': '1794952795591',
          'recipe_type': '["ProofMode"]',
          'recipe_payload':
              '["bafybeicjmf7zlue7bnjswxxr6rrcylws6vjeggefhkbza4abde6zyu25b4"]',
          'media_type': '["jpg"]',
          'media_data':
              '["bafybeigdxwvilvgwhz4nzt6v66a5sejhs66r2bec7mdrp2hfn4astttwju"]',
          'memo':
              'org.witness.proofmode.ProofModeApp v3.5.1-BETA-1-debug '
              'autogenerated=true',
        },
        'geometry': {
          'type': 'Point',
          'coordinates': [-122.084, 37.421998333333335],
        },
        'sourceSrid': 4326,
        'locationValid': true,
        'compliant': false,
        'issues': [
          {'code': 'unknown_lp_version', 'field': 'lp_version', 'detail': null},
        ],
        'dataHex': abiData(item),
        'signedPackage': item['data'],
        'domainChainId': 84532,
      });
    });

    test('a signed package of EAS offchain version 1 is decoded from its '
        'sig.message.data, and returned unchanged with its ABI data and the '
        'chain id its signed domain names', () {
      final item = recordedItem('sepolia-legacy-offchain-v1.json');

      final result = process(item);

      expect(result, {
        'base': {
          'lp_version': null,
          'srs': 'EPSG:4326',
          'location_type': 'geojson-point',
          'location': '{"type":"Point","coordinates":[-122.4194,37.7749]}',
        },
        'extras': {
          'eventTimestamp': '1773168751',
          'recipeType': <Object?>[],
          'recipePayload': <Object?>[],
          'mediaType': <Object?>[],
          'mediaData': <Object?>[],
          'memo': 'Hello World!',
        },
        'geometry': {
          'type': 'Point',
          'coordinates': [-122.4194, 37.7749],
        },
        'sourceSrid': 4326,
        'locationValid': true,
        'compliant': false,
        'issues': [
          {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
        ],
        'dataHex': abiData(item),
        'signedPackage': item['data'],
        'domainChainId': 11155111,
      });
    });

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
        'extras': {
          'eventTimestamp': '1774033116',
          'recipeType': <Object?>[],
          'recipePayload': <Object?>[],
          'mediaType': <Object?>[],
          'mediaData': <Object?>[],
          'memo': 'Hello world!',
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
        'extras': <String, Object?>{},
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

    // Two bytes of data, and 384 bytes written for another schema.
    for (final name in [
      'base-legacy-undecodable-short.json',
      'base-sepolia-legacy-undecodable.json',
    ]) {
      test('data that does not decode against its schema ($name) gives a '
          'result with null base fields, no extras and undecodable_data', () {
        final result = process(recordedItem(name));

        expect(result, {
          'base': {
            'lp_version': null,
            'srs': null,
            'location_type': null,
            'location': null,
          },
          'extras': <String, Object?>{},
          'geometry': null,
          'sourceSrid': null,
          'locationValid': false,
          'compliant': false,
          'issues': [
            {
              'code': 'undecodable_data',
              'field': null,
              'detail': 'LP_INVALID_PAYLOAD',
            },
          ],
        });
      });
    }

    test('a schema string with stray spaces after its commas decodes', () {
      // Expected values decoded independently with viem.
      final result = process(recordedItem('sepolia-v0.1-stray-spaces.json'));

      expect(
        result['base'],
        allOf(
          containsPair('srs', 'EPSG:4326'),
          containsPair('location_type', 'decimalDegrees'),
          containsPair('location', '40.7128,-74.0060'),
        ),
      );
      expect(
        result['extras'],
        allOf(
          containsPair('eventTimestamp', '1692112120'),
          containsPair('memo', ''),
          containsPair('recipeType', 'ProofMode'),
          containsPair('recipePayload', [
            'ProofMode',
            'QmExampleCIDOfTheZipFile',
          ]),
          containsPair('mediaData', 'QmExampleCIDOfTheZipFile'),
          containsPair('mediaType', 'application/zip'),
        ),
      );
    });

    test('a recorded attestation\'s data cut short, so that a string offset '
        'points past its end, gives undecodable_data', () {
      // The decoder throws an Error here, not an exception.
      final item = recordedItem('sepolia-v0.2.0-geojson-point.json');
      final data = abiData(item);

      final result = process({...item, 'data': data.substring(0, 2 + 3 * 64)});

      expect(result['locationValid'], false);
      expect(result['issues'], [
        {
          'code': 'undecodable_data',
          'field': null,
          'detail': 'LP_INVALID_PAYLOAD',
        },
      ]);
      expectInvariants(result);
    });

    test('a signed package whose ABI data does not decode gives '
        'undecodable_data, and the package still comes back unchanged with '
        'its ABI data and the chain id its domain names', () {
      // Constructed, never recorded: the recorded ProofMode package with its
      // sig.message.data cut short, every other byte as received.
      final item = recordedItem('base-sepolia-proofmode-offchain.json');
      final hex = abiData(item);
      final cut = hex.substring(0, 2 + 3 * 64);
      final package = (item['data'] as String).replaceFirst(hex, cut);

      final result = process({...item, 'data': package});

      expect(result, {
        'base': {
          'lp_version': null,
          'srs': null,
          'location_type': null,
          'location': null,
        },
        'extras': <String, Object?>{},
        'geometry': null,
        'sourceSrid': null,
        'locationValid': false,
        'compliant': false,
        'issues': [
          {
            'code': 'undecodable_data',
            'field': null,
            'detail': 'LP_INVALID_PAYLOAD',
          },
        ],
        'dataHex': cut,
        'signedPackage': package,
        'domainChainId': 84532,
      });
      expectInvariants(result);
    });

    // Each 0.2-schema fixture whose version AbiEncoder accepts.
    for (final name in [
      'base-sepolia-proofmode-offchain.json',
      'base-sepolia-proofmode-offchain-shifted.json',
      'sepolia-v0.2.0-geojson-point.json',
    ]) {
      test('$name decodes to values that AbiEncoder encodes back to its '
          'data', () {
        final item = recordedItem(name);
        final result = process(item);

        expect(
          encode(
            item['schema'] as String,
            result['base'] as Map<String, Object?>,
            result['extras'] as Map,
          ),
          abiData(item),
        );
      });
    }

    test('values of every kind AbiEncoder writes decode in JSON-safe form, '
        'and an extra named time or limit stays in extras', () {
      const schema =
          'string lp_version,string srs,string location_type,string location,'
          'uint256 big,int64 negative,bool flag,address wallet,bytes32 digest,'
          'bytes blob,string[] tags,uint8[] counts,address[] wallets,'
          'uint256 time,string limit';
      const base = {
        'lp_version': '0.2.0',
        'srs': 'http://www.opengis.net/def/crs/OGC/1.3/CRS84',
        'location_type': 'geojson-point',
        'location': '{"type":"Point","coordinates":[-122.4194,37.7749]}',
      };
      final digest = '0x${'ab' * 32}';
      final data = encode(schema, base, {
        'big': '1606938044258990275541962092341162602522202993782792835301376',
        'negative': '-42',
        'flag': true,
        'wallet': '0xbEd1e6E87bB90D4c3B84CD78e7B4D92fD949d5cE',
        'digest': digest,
        'blob': '0x0102',
        'tags': ['a', 'b'],
        'counts': ['1', '2'],
        'wallets': ['0xbEd1e6E87bB90D4c3B84CD78e7B4D92fD949d5cE'],
        'time': '1781399784',
        'limit': 'ten',
      });

      final result = process({'schema': schema, 'data': data});

      expect(result['base'], base);
      expect(result['extras'], {
        'big': '1606938044258990275541962092341162602522202993782792835301376',
        'negative': '-42',
        'flag': true,
        'wallet': '0xbed1e6e87bb90d4c3b84cd78e7b4d92fd949d5ce',
        'digest': digest,
        'blob': '0x0102',
        'tags': ['a', 'b'],
        'counts': ['1', '2'],
        'wallets': ['0xbed1e6e87bb90d4c3b84cd78e7b4d92fd949d5ce'],
        'time': '1781399784',
        'limit': 'ten',
      });
      expectInvariants(result);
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
        'extras': {
          'eventTimestamp': '1748871151',
          'recipeType': <Object?>[],
          'recipePayload': <Object?>[],
          'mediaType': <Object?>[],
          'mediaData': <Object?>[],
          'memo': 'Onchain test from Astral SDK - London location',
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
      // Constructed, not recorded: data that starts as a signed package does
      // but is not one, which the engine faults on whatever rules it holds.
      final response = handle({
        'id': 'p2',
        'cmd': 'process',
        'input': {
          'items': [
            {
              'schema': recordedItem('sepolia-legacy-geojson.json')['schema'],
              'data': '{"not":"a signed package"}',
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
