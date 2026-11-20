import 'dart:convert';
import 'dart:io';

import 'package:blockchain_utils/blockchain_utils.dart';
import 'package:index_engine/index_engine.dart';
import 'package:location_protocol/location_protocol.dart';
import 'package:test/test.dart';

/// A `process` item from an attestation recorded from EAS Scan in the repo's
/// shared fixtures: its schema string, its data as received, and its time. An
/// offchain attestation's data is its signed package.
Map<String, Object?> recordedItem(String name) {
  final body = jsonDecode(
    File('../../test/fixtures/eas-scan/$name').readAsStringSync(),
  );
  final attestation = body['data']['attestation'] as Map<String, Object?>;
  return {
    'schema': (attestation['schema'] as Map<String, Object?>)['schema'],
    'data': attestation['data'],
    'time': attestation['time'],
  };
}

/// The `process` items of a recorded attestation page from Sepolia, by
/// attestation UID: the schema string is the one on Sepolia's recorded schema
/// page whose UID is [schemaUid].
Map<String, Map<String, Object?>> recordedPageItems(
  String name,
  String schemaUid,
) {
  Object? read(String name) =>
      jsonDecode(File('../../test/fixtures/eas-scan/$name').readAsStringSync());
  final schemata =
      ((read('sepolia-schema-page.json') as Map)['data'] as Map)['schemata']
          as List;
  final schema = schemata.cast<Map>().firstWhere((schema) {
    final classified = handle({
      'id': 'c1',
      'cmd': 'classify-schema',
      'input': schema,
    });
    return (classified['result'] as Map)['uid'] == schemaUid;
  })['schema'];
  final attestations =
      ((read(name) as Map)['data'] as Map)['attestations'] as List;
  return {
    for (final attestation in attestations.cast<Map>())
      attestation['id'] as String: {
        'schema': schema,
        'data': attestation['data'],
        'time': attestation['time'],
      },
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

/// A result's extras with its event timestamp back under the schema's own
/// name, which `classify-schema`'s field map gives.
Map<String, Object?> nonBaseFields(
  Map<String, Object?> item,
  Map<String, Object?> result,
) {
  final classified = handle({
    'id': 'c1',
    'cmd': 'classify-schema',
    'input': {
      'schema': item['schema'],
      'resolver': '0x0000000000000000000000000000000000000000',
      'revocable': true,
    },
  });
  final fieldMap = (classified['result'] as Map)['fieldMap'] as Map;
  return {
    ...result['extras'] as Map<String, Object?>,
    if (fieldMap['event_timestamp'] case final String name)
      name: result['eventTimestamp'],
  };
}

/// Constructed, never recorded: the recorded ProofMode attestation with its
/// event timestamp replaced by [value], ABI-encoded with AbiEncoder onto the
/// ProofMode schema string, at the attestation's recorded time.
Map<String, Object?> proofModeWithEventTimestamp(String value) {
  final item = recordedItem('base-sepolia-proofmode-offchain.json');
  final result = process(item);
  return {
    ...item,
    'data': encode(
      item['schema'] as String,
      result['base'] as Map<String, Object?>,
      {...result['extras'] as Map, 'event_timestamp': value},
    ),
  };
}

/// Constructed, never recorded: the recorded 0.2.0 record's base fields and
/// [extras], ABI-encoded with AbiEncoder onto [schema], at that record's time.
Map<String, Object?> constructed(String schema, Map<String, Object?> extras) {
  final item = recordedItem('sepolia-v0.2.0-geojson-point.json');
  return {
    'schema': schema,
    'data': encode(
      schema,
      process(item)['base'] as Map<String, Object?>,
      extras,
    ),
    'time': item['time'],
  };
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
        'eventTimestamp': '1794952795591',
        'eventTime': 1794952795,
        'extras': {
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
          {
            'code': 'event_timestamp_read_as_milliseconds',
            'field': 'event_timestamp',
            'detail': null,
          },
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
        'eventTimestamp': '1773168751',
        'eventTime': 1773168751,
        'extras': {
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
        'eventTimestamp': '1774033116',
        'eventTime': 1774033116,
        'extras': {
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
        'eventTimestamp': null,
        'eventTime': null,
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
          'eventTimestamp': null,
          'eventTime': null,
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
      expect(result['eventTimestamp'], '1692112120');
      expect(
        result['extras'],
        allOf(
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
        'eventTimestamp': null,
        'eventTime': null,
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
            nonBaseFields(item, result),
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

      final result = process({
        'schema': schema,
        'data': data,
        'time': 1781399784,
      });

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

    group('event time', () {
      // Recorded cases are attestations as EAS Scan returned them. Constructed
      // cases, which real data does not hold, ABI-encode values onto a real
      // schema string with AbiEncoder; each says so.
      test('a value in seconds under eventTimestamp is the event time as it '
          'is, with no issue, and leaves extras', () {
        final result = process(recordedItem('sepolia-legacy-geojson.json'));

        expect(result['eventTimestamp'], '1748871151');
        expect(result['eventTime'], 1748871151);
        expect(result['extras'], isNot(contains('eventTimestamp')));
        expect(result['issues'], [
          {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
        ]);
        expectInvariants(result);
      });

      test('a value in milliseconds under event_timestamp is read as '
          'milliseconds, to whole seconds, with an issue saying so', () {
        final result = process(
          recordedItem('base-sepolia-proofmode-offchain.json'),
        );

        expect(result['eventTimestamp'], '1794952795591');
        expect(result['eventTime'], 1794952795);
        expect(result['extras'], isNot(contains('event_timestamp')));
        expect(
          result['issues'],
          contains(
            equals({
              'code': 'event_timestamp_read_as_milliseconds',
              'field': 'event_timestamp',
              'detail': null,
            }),
          ),
        );
        expectInvariants(result);
      });

      test('a value in microseconds is read as microseconds, to whole '
          'seconds, with an issue saying so', () {
        final result = process(proofModeWithEventTimestamp('1794952795591000'));

        expect(result['eventTimestamp'], '1794952795591000');
        expect(result['eventTime'], 1794952795);
        expect(
          result['issues'],
          contains(
            equals({
              'code': 'event_timestamp_read_as_microseconds',
              'field': 'event_timestamp',
              'detail': null,
            }),
          ),
        );
        expectInvariants(result);
      });

      test('a value in nanoseconds is read as nanoseconds, to whole '
          'seconds, with an issue saying so', () {
        final result = process(
          proofModeWithEventTimestamp('1794952795591000000'),
        );

        expect(result['eventTimestamp'], '1794952795591000000');
        expect(result['eventTime'], 1794952795);
        expect(
          result['issues'],
          contains(
            equals({
              'code': 'event_timestamp_read_as_nanoseconds',
              'field': 'event_timestamp',
              'detail': null,
            }),
          ),
        );
        expectInvariants(result);
      });

      test('zero means unset: the event timestamp is kept as attested, with '
          'no event time and no issue about it', () {
        final result = process(
          recordedItem('base-sepolia-proofmode-offchain-shifted.json'),
        );

        expect(result['eventTimestamp'], '0');
        expect(result['eventTime'], null);
        expect(result['issues'], [
          {
            'code': 'unrecognised_location_type',
            'field': 'location_type',
            'detail': null,
          },
          {'code': 'unknown_lp_version', 'field': 'lp_version', 'detail': null},
        ]);
        expectInvariants(result);
      });

      test('a value before the floor, 2000-01-01T00:00:00Z, gives no event '
          'time and event_timestamp_implausible', () {
        final result = process(proofModeWithEventTimestamp('946684799'));

        expect(result['eventTimestamp'], '946684799');
        expect(result['eventTime'], null);
        expect(
          result['issues'],
          contains(
            equals({
              'code': 'event_timestamp_implausible',
              'field': 'event_timestamp',
              'detail': null,
            }),
          ),
        );
        expectInvariants(result);
      });

      test('a value more than a day after the attestation\'s own time gives '
          'no event time and event_timestamp_implausible', () {
        // The recorded attestation's time is 1794953227.
        final result = process(proofModeWithEventTimestamp('1795039628'));

        expect(result['eventTimestamp'], '1795039628');
        expect(result['eventTime'], null);
        expect(
          result['issues'],
          contains(
            equals({
              'code': 'event_timestamp_implausible',
              'field': 'event_timestamp',
              'detail': null,
            }),
          ),
        );
        expectInvariants(result);
      });

      test('a bare timestamp field is read as the event timestamp', () {
        // Constructed on the real 0.2 schema string 0xe1ec9a50…, whose
        // attestations the repo has not recorded.
        final result = process(
          constructed(
            'string lp_version,string srs,string location_type,'
            'string location,uint256 timestamp,string memo',
            {'timestamp': '1774033116', 'memo': 'Hello world!'},
          ),
        );

        expect(result['eventTimestamp'], '1774033116');
        expect(result['eventTime'], 1774033116);
        expect(result['extras'], {'memo': 'Hello world!'});
        expectInvariants(result);
      });

      // Constructed on schema strings no real schema has: none names more
      // than one of the three fields.
      test('of event_timestamp, eventTimestamp and timestamp, event_timestamp '
          'is read and the others stay in extras', () {
        final result = process(
          constructed(
            'string lp_version,string srs,string location_type,'
            'string location,uint256 timestamp,uint256 eventTimestamp,'
            'uint256 event_timestamp',
            {
              'timestamp': '1774033001',
              'eventTimestamp': '1774033002',
              'event_timestamp': '1774033003',
            },
          ),
        );

        expect(result['eventTimestamp'], '1774033003');
        expect(result['eventTime'], 1774033003);
        expect(result['extras'], {
          'timestamp': '1774033001',
          'eventTimestamp': '1774033002',
        });
        expectInvariants(result);
      });

      test('of eventTimestamp and timestamp, eventTimestamp is read and '
          'timestamp stays in extras', () {
        final result = process(
          constructed(
            'string lp_version,string srs,string location_type,'
            'string location,uint256 timestamp,uint256 eventTimestamp',
            {'timestamp': '1774033001', 'eventTimestamp': '1774033002'},
          ),
        );

        expect(result['eventTimestamp'], '1774033002');
        expect(result['eventTime'], 1774033002);
        expect(result['extras'], {'timestamp': '1774033001'});
        expectInvariants(result);
      });

      test('a timestamp typed string stays in extras, and the record has no '
          'event timestamp', () {
        // Constructed on the real 0.2 schema string 0xe1ec9a50… with its
        // timestamp typed string, as a non-indexable Sepolia schema types it.
        final result = process(
          constructed(
            'string lp_version,string srs,string location_type,'
            'string location,string timestamp,string memo',
            {'timestamp': '1774033116', 'memo': 'Hello world!'},
          ),
        );

        expect(result['eventTimestamp'], null);
        expect(result['eventTime'], null);
        expect(result['extras'], {
          'timestamp': '1774033116',
          'memo': 'Hello world!',
        });
        expectInvariants(result);
      });

      test('a timestamp typed as an integer array stays in extras, and the '
          'record has no event timestamp', () {
        // Constructed on the real 0.2 schema string 0xe1ec9a50… with its
        // timestamp typed uint256[], which no real schema does.
        final result = process(
          constructed(
            'string lp_version,string srs,string location_type,'
            'string location,uint256[] timestamp,string memo',
            {
              'timestamp': ['1774033116'],
              'memo': 'Hello world!',
            },
          ),
        );

        expect(result['eventTimestamp'], null);
        expect(result['eventTime'], null);
        expect(result['extras'], {
          'timestamp': ['1774033116'],
          'memo': 'Hello world!',
        });
        expectInvariants(result);
      });

      // Each unit's bound is the first value of the next unit, and the value
      // below it is the last of its own. Each of these values is implausible,
      // so the record has no event time; the issues still say how the value
      // was read.
      for (final (value, unit) in [
        ('99999999999', 'seconds'),
        ('100000000000', 'milliseconds'),
        ('99999999999999', 'milliseconds'),
        ('100000000000000', 'microseconds'),
        ('99999999999999999', 'microseconds'),
        ('100000000000000000', 'nanoseconds'),
      ]) {
        test('$value is read as $unit', () {
          final result = process(proofModeWithEventTimestamp(value));

          expect(
            [
              for (final issue in result['issues'] as List)
                if ((issue['code'] as String).startsWith('event_timestamp'))
                  issue['code'],
            ],
            [
              if (unit != 'seconds') 'event_timestamp_read_as_$unit',
              'event_timestamp_implausible',
            ],
          );
          expectInvariants(result);
        });
      }

      test('a value at the floor, or exactly a day after the attestation\'s '
          'own time, is plausible', () {
        // The recorded attestation's time is 1794953227.
        for (final value in ['946684800', '1795039627']) {
          final result = process(proofModeWithEventTimestamp(value));

          expect(result['eventTime'], int.parse(value));
          expect(
            (result['issues'] as List).map((issue) => issue['code']),
            isNot(contains('event_timestamp_implausible')),
          );
          expectInvariants(result);
        }
      });

      test('an event timestamp read in another unit, or implausible, leaves a '
          'compliant record compliant', () {
        // Constructed on the real ProofMode schema string, under the recorded
        // 0.2.0 record's base fields.
        for (final value in [
          '1774033116000',
          '1774033116000000',
          '1774033116000000000',
          '946684799',
        ]) {
          final result = process(
            constructed(
              'string lp_version,string srs,string location_type,'
              'string location,uint256 event_timestamp,string recipe_type,'
              'string recipe_payload,string media_type,string media_data,'
              'string memo',
              {
                'event_timestamp': value,
                'recipe_type': '',
                'recipe_payload': '',
                'media_type': '',
                'media_data': '',
                'memo': '',
              },
            ),
          );

          expect(result['compliant'], true, reason: value);
          expect(result['issues'], isNotEmpty, reason: value);
          expectInvariants(result);
        }
      });

      test('records in one schema that mix seconds and milliseconds each get '
          'their event time, and only the milliseconds carry an issue', () {
        // All 15 attestations on Sepolia's schema 0x509c17cf…, as recorded.
        // Expected values are EAS Scan's own decoding (rules-vs-data
        // samples.ndjson), cut to whole seconds by hand.
        final results = {
          for (final MapEntry(key: uid, value: item) in recordedPageItems(
            'sepolia-0x509c17cf-page-1.json',
            '0x509c17cf111fe8cf0a14f96ea1273e31389dd3812a042390d30ac1ad730c8286',
          ).entries)
            uid: process(item),
        };

        expect(
          {
            for (final MapEntry(key: uid, value: result) in results.entries)
              uid: (result['eventTimestamp'], result['eventTime']),
          },
          {
            '0x5a6d970ec1fedc3af5171d0b8d538ea6efafa6655d59d6d0da4564322a56e023':
                ('1754671273437', 1754671273),
            '0x43c4218fa782c1e6c83d8566eab00b12e64e90ec412f1130f7ff69885f032247':
                ('1754562489576', 1754562489),
            '0x4d069fd0caf474b9b6ee41a6a96d644b973979a837736f6fa935de4f0719403f':
                ('1754562489576', 1754562489),
            '0xafb27360292463b7c2edb57bc9f4c3f16e1a7330aa3fd7ea0daee48508517ba7':
                ('1754562489576', 1754562489),
            '0xe0efe309ce4a12f32ed6bf599d816fbf7c96c45ef2e1f91b18017088e0dab2d3':
                ('1754562489576', 1754562489),
            '0x554a7f15c58cdada13e9c94f04779e49e2735f85a39b3d605d43d9683c170fe0':
                ('1754562489576', 1754562489),
            '0x1c581a767283919d8fd8a38d56f7f5417b7a10b597b48f5d81fea38c206399f8':
                ('1754422648303', 1754422648),
            '0x69ee07ba684c523cf6f777c20f9e4d975ad6d66beec814e4341a3e5429210e39':
                ('1754562489576', 1754562489),
            '0xe717b5e5a8358f724ca7847d8964be10fc1d82e644767a584380c68cf6ff38fa':
                ('1754562489576', 1754562489),
            '0xe22f66f8d0d1410582119e9f385346e08addde5720ab9f5e8b292dd2bcee0cb0':
                ('1754562489576', 1754562489),
            '0x93c5e7d7425bef2010144e7ddcd9443d0434bcd13b05b359c178d4220d03f21d':
                ('1754562489576', 1754562489),
            '0x2a25884d3dcaa47165ea2a59f7919b48a6259da5a7abc3073da586b0dbf27937':
                ('1754562489576', 1754562489),
            '0x03586754683d34ddf34e647416065bad03f49c7ad52f62a83baa74930acbf0bc':
                ('1756473477837', 1756473477),
            '0x13be9c19ef5053776300f2bf6ecfac2aee83a9ad04e080e2fff930693012f7d6':
                ('1756474832222', 1756474832),
            '0xc36470f330c413aa21a1e0b4a13b32f12dd40946bceeedf23a471c9c72762bdb':
                ('1760382051', 1760382051),
          },
        );
        for (final result in results.values) {
          final milliseconds = (result['eventTimestamp'] as String).length > 10;
          expect(
            (result['issues'] as List).map((issue) => issue['code']),
            milliseconds
                ? contains('event_timestamp_read_as_milliseconds')
                : isNot(contains('event_timestamp_read_as_milliseconds')),
          );
          expectInvariants(result);
        }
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
        'eventTimestamp': '1748871151',
        'eventTime': 1748871151,
        'extras': {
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
  });
}
