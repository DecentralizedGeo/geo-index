import 'dart:convert';
import 'dart:io';

import 'package:blockchain_utils/blockchain_utils.dart';
import 'package:index_engine/index_engine.dart';
import 'package:location_protocol/location_protocol.dart';
import 'package:on_chain/on_chain.dart';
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
      },
  };
}

/// The 1,742 attestations of the 2026-11-18 rules-vs-data review as raw data,
/// built by `tool/build_rules_vs_data_sample.dart`: `schemas` maps each schema
/// UID to its string, and each of `attestations` has its chain id, schema UID,
/// UID, time, whether it is offchain, and its ABI data.
Map<String, Object?> rulesVsDataSample() => jsonDecode(
  utf8.decode(
    gzip.decode(
      File(
        '../../test/fixtures/rules-vs-data/sample.json.gz',
      ).readAsBytesSync(),
    ),
  ),
);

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

/// Constructed, never recorded: the recorded 0.2.0 record's base fields and
/// [extras], ABI-encoded with AbiEncoder onto [schema].
Map<String, Object?> constructed(String schema, Map<String, Object?> extras) {
  final item = recordedItem('sepolia-v0.2.0-geojson-point.json');
  return {
    'schema': schema,
    'data': encode(
      schema,
      process(item)['base'] as Map<String, Object?>,
      extras,
    ),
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

/// ABI-encodes one value per field of a schema string with `on_chain`, for
/// the cases this file builds itself. A field given no value takes its type's
/// empty value.
String encodeFields(String schema, Map<String, Object?> values) {
  final fields = [
    for (final field in schema.split(','))
      (type: field.split(' ').first, name: field.split(' ').last),
  ];
  final tuple = AbiParameter(
    name: null,
    type: 'tuple',
    components: [
      for (final field in fields)
        AbiParameter(name: field.name, type: field.type),
    ],
  );
  final encoded = tuple.abiEncode([
    for (final field in fields)
      values[field.name] ??
          (field.type.endsWith(']')
              ? <Object?>[]
              : field.type.startsWith('uint')
              ? BigInt.zero
              : ''),
  ]).encoded;
  return '0x${BytesUtils.toHexString(encoded)}';
}

/// The issues of a result that affect `compliant` by the issue lookup table
/// `info` serves: the compliance pass's issues, without the location pass's.
List<Object?> complianceIssues(Map<String, Object?> result) {
  final info =
      handle({'id': 'i', 'cmd': 'info', 'input': {}})['result']
          as Map<String, Object?>;
  final compliance = {
    for (final kind in info['issues'] as List)
      if ((kind as Map)['affects'] == 'compliant') kind['code'],
  };
  return [
    for (final issue in result['issues'] as List)
      if (compliance.contains((issue as Map)['code'])) issue,
  ];
}

/// The 0.2 schema `0x3902cc7b…` and the legacy schema `0xba4171c9…`, as
/// Sepolia's EAS Scan gives them.
const v02Schema =
    'string lp_version,string srs,string location_type,string location';
const legacySchema =
    'uint256 eventTimestamp,string srs,string locationType,string location,'
    'string[] recipeType,bytes[] recipePayload,string[] mediaType,'
    'string[] mediaData,string memo';

/// The base-field values of the recorded compliant 0.2.0 attestation
/// `sepolia-v0.2.0-geojson-point.json`, which the built cases start from.
const compliantValues = {
  'lp_version': '0.2.0',
  'srs': 'http://www.opengis.net/def/crs/OGC/1.3/CRS84',
  'location_type': 'geojson-point',
  'location': '{"type":"Point","coordinates":[-122.4194,37.7749]}',
};

/// Every recorded attestation the engine tests use.
const fixtures = [
  'base-sepolia-proofmode-offchain.json',
  'base-sepolia-proofmode-offchain-shifted.json',
  'sepolia-legacy-offchain-v1.json',
  'sepolia-v0.2.0-geojson-point.json',
  'base-sepolia-v0.2-point.json',
  'sepolia-legacy-geojson.json',
  'base-sepolia-v0.2-polygon.json',
  'base-legacy-undecodable-short.json',
  'base-sepolia-legacy-undecodable.json',
  'sepolia-v0.1-stray-spaces.json',
  'optimism-legacy-3857-point.json',
  'sepolia-legacy-wgs84-geojson.json',
  'sepolia-legacy-linestring.json',
  'sepolia-v0.2-point-not-geojson.json',
  'sepolia-0x935eea8a-feature-collection.json',
  'celo-legacy-geojson-feature.json',
];

void main() {
  setUpAll(() => loadH3('build/libh3.so'));

  group('process', () {
    test('both invariants hold on every fixture', () {
      for (final name in fixtures) {
        expectInvariants(process(recordedItem(name)));
      }
    });

    test('both invariants hold on every attestation of the rules-vs-data '
        'sample', () {
      final sample = rulesVsDataSample();
      final schemas = (sample['schemas'] as Map).cast<String, String>();
      final attestations = (sample['attestations'] as List).cast<Map>();
      final response = handle({
        'id': 'p1',
        'cmd': 'process',
        'input': {
          'items': [
            for (final attestation in attestations)
              {
                'schema': schemas[attestation['schema']],
                'data': attestation['data'],
              },
          ],
        },
      });
      final results = (response['result'] as Map)['results'] as List;
      expect(results, hasLength(1742));
      for (final (i, result) in results.cast<Map<String, Object?>>().indexed) {
        expect(result, isNot(contains('error')), reason: '${attestations[i]}');
        expectInvariants(result);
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
        'eventTime': 1794952795,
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
          {
            'code': 'axis_order_differs_from_srs',
            'field': 'srs',
            'detail': null,
          },
          {'code': 'unknown_lp_version', 'field': 'lp_version', 'detail': null},
          {
            'code': 'event_time_read_as_milliseconds',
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
        'eventTime': 1773168751,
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
          {
            'code': 'axis_order_differs_from_srs',
            'field': 'srs',
            'detail': null,
          },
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
        // GeoJSON text is in no listed version's registry.
        {
          'code': 'location_type_not_in_registry',
          'field': 'location_type',
          'detail': null,
        },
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
        'eventTime': 1774033116,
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
        'eventTime': null,
        'extras': <String, Object?>{},
        'geometry': {
          'type': 'Point',
          'coordinates': [-122.4194, 37.7749],
        },
        'sourceSrid': 4326,
        'locationValid': true,
        'compliant': true,
        'issues': [
          {
            'code': 'axis_order_differs_from_srs',
            'field': 'srs',
            'detail': null,
          },
        ],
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
      expect(
        result['extras'],
        allOf(
          containsPair('memo', ''),
          containsPair('eventTimestamp', '1692112120'),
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

    group('event time', () {
      // Recorded cases are attestations as EAS Scan returned them. Constructed
      // cases, which real data does not hold, ABI-encode values onto a real
      // schema string with AbiEncoder; each says so.

      /// Constructed on the real 0.2 schema string 0xe1ec9a50…, with its
      /// event-time field named [name] and typed [type], holding [value].
      Map<String, Object?> withEventTime(
        String value, {
        String type = 'string',
        String name = 'event_timestamp',
      }) => process(
        constructed(
          'string lp_version,string srs,string location_type,'
          'string location,$type $name,string memo',
          {name: value, 'memo': 'Hello world!'},
        ),
      );

      /// The codes and details of a result's event-time issues, by field.
      List<(Object?, Object?, Object?)> eventTimeIssues(
        Map<String, Object?> result,
      ) => [
        for (final issue in (result['issues'] as List).cast<Map>())
          if ((issue['code'] as String).startsWith('event_time'))
            (issue['code'], issue['field'], issue['detail']),
      ];

      /// An RFC 3339 instant in Unix seconds.
      int seconds(String instant) =>
          DateTime.parse(instant).millisecondsSinceEpoch ~/ 1000;

      // The 36 cases of #39, a string read by the gate in front of DateTime.
      // Each accepted one gives its instant, with the issue saying how it was
      // read, or none.
      for (final (input, instant, code) in [
        ('2025-05-14T03:17:18.049Z', '2025-05-14T03:17:18Z', null),
        ('2025-10-31T14:00:00+02:00', '2025-10-31T12:00:00Z', null),
        ('2025-10-31T14:00+0200', '2025-10-31T12:00:00Z', null),
        ('2025-10-31T14:00:00-05:30', '2025-10-31T19:30:00Z', null),
        ('2025-10-31 14:00:00', '2025-10-31T14:00:00Z', 'assumed_utc'),
        ('2025-10-31T14:00:00', '2025-10-31T14:00:00Z', 'assumed_utc'),
        ('2025-10-31t14:00:00z', '2025-10-31T14:00:00Z', null),
        ('2025-10-31T14:00Z', '2025-10-31T14:00:00Z', null),
        ('2025-10-31', '2025-10-31T00:00:00Z', 'read_as_date'),
        ('  2025-10-31  ', '2025-10-31T00:00:00Z', 'read_as_date'),
        ('2025', '2025-01-01T00:00:00Z', 'read_as_year'),
        ('2025-10-31T14:00:00.123456789Z', '2025-10-31T14:00:00Z', null),
        ('1969-12-31T00:00:00Z', '1969-12-31T00:00:00Z', null),
        ('2024-02-29', '2024-02-29T00:00:00Z', 'read_as_date'),
        ('2025-03-09T02:30:00', '2025-03-09T02:30:00Z', 'assumed_utc'),
        ('2025-11-02T01:30:00', '2025-11-02T01:30:00Z', 'assumed_utc'),
        ('2025-03-09', '2025-03-09T00:00:00Z', 'read_as_date'),
      ]) {
        test('"$input" is read as $instant', () {
          final result = withEventTime(input);

          expect(result['eventTime'], seconds(instant));
          expect(eventTimeIssues(result), [
            if (code != null) ('event_time_$code', 'event_timestamp', null),
          ]);
          expect(result['extras'], containsPair('event_timestamp', input));
          expectInvariants(result);
        });
      }
      for (final (input, detail) in [
        ('2025-02-30', 'unknown_format'),
        ('2025-02-29', 'unknown_format'),
        ('2100-02-29', 'unknown_format'),
        ('2025-10-31T25:00:00Z', 'unknown_format'),
        ('2025-10-31T14:60:00Z', 'unknown_format'),
        ('2025-10-31T14:00:60Z', 'unknown_format'),
        ('2025-13-01', 'unknown_format'),
        ('2025-10', 'unknown_format'),
        ('2025-W44-5', 'unknown_format'),
        ('2025-304', 'unknown_format'),
        ('2025-08-04 ~ 2025-10-22', 'date_range'),
        ('2025-10-31Tgarbage', 'unknown_format'),
        ('2025-10-31 extra', 'unknown_format'),
        ('03/04/2026', 'unknown_format'),
        ('31/10/2025', 'unknown_format'),
        ('Oct 31, 2025', 'unknown_format'),
        ('tomorrow', 'unknown_format'),
        // Not in the 36: an offset out of range, and the other range forms.
        ('2025-10-31T14:00:00+25:00', 'unknown_format'),
        ('2025-10-31T14:00:00+02:60', 'unknown_format'),
        ('2025-10-31/2025-11-02', 'date_range'),
        ('2025-10-31T14:00Z to 2025-11-02', 'date_range'),
        ('2025-10-06 ~ 2025-10-06', 'date_range'),
        // A hyphen joins a range only with a space on each side: a date's own
        // hyphens never have one.
        ('2025-01-01T10:00Z - 2025-01-01T12:00Z', 'date_range'),
        ('2025-08-04 - 2025-10-22', 'date_range'),
        ('2025-08-04-2025-10-22', 'unknown_format'),
        ('2025-08-04 - soon', 'unknown_format'),
        // Both ends must be dates, date-times or 4-digit years: other numbers
        // joined by a separator are not a range.
        ('2025 - 2026', 'date_range'),
        ('2025/2025-12-31', 'date_range'),
        ('5 / 10', 'unknown_format'),
        ('10/2025', 'unknown_format'),
        ('10/31', 'unknown_format'),
        ('1774033116 ~ 1774036716', 'unknown_format'),
      ]) {
        test('"$input" is not read, with event_time_unreadable '
            '($detail)', () {
          final result = withEventTime(input);

          expect(result['eventTime'], null);
          expect(eventTimeIssues(result), [
            ('event_time_unreadable', 'event_timestamp', detail),
          ]);
          expect(result['extras'], containsPair('event_timestamp', input));
          expectInvariants(result);
        });
      }

      test('"20251031", the last of the 36, is not read as a date: a numeric '
          'string follows the integer rules, so it is 8 digits of seconds', () {
        final result = withEventTime('20251031');

        expect(result['eventTime'], 20251031);
        expect(eventTimeIssues(result), isEmpty);
      });

      test('an empty or blank string, the 36th case, is unset: no event time '
          'and no issue', () {
        for (final input in ['', '   ']) {
          final result = withEventTime(input);

          expect(result['eventTime'], null);
          expect(eventTimeIssues(result), isEmpty);
          expect(result['extras'], containsPair('event_timestamp', input));
        }
      });

      test('a value in seconds under eventTimestamp is the event time as it '
          'is, with no issue, and stays in extras', () {
        final result = process(recordedItem('sepolia-legacy-geojson.json'));

        expect(result, isNot(contains('eventTimestamp')));
        expect(result['eventTime'], 1748871151);
        expect(result['extras'], containsPair('eventTimestamp', '1748871151'));
        expect(result['issues'], [
          {
            'code': 'axis_order_differs_from_srs',
            'field': 'srs',
            'detail': null,
          },
          {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
        ]);
        expectInvariants(result);
      });

      test('a value in milliseconds under event_timestamp is read as '
          'milliseconds, to whole seconds, with an issue saying so', () {
        final result = process(
          recordedItem('base-sepolia-proofmode-offchain.json'),
        );

        expect(result['eventTime'], 1794952795);
        expect(
          result['extras'],
          containsPair('event_timestamp', '1794952795591'),
        );
        expect(eventTimeIssues(result), [
          ('event_time_read_as_milliseconds', 'event_timestamp', null),
        ]);
        expectInvariants(result);
      });

      test('zero means unset: no event time and no issue, and the value stays '
          'in extras', () {
        final result = process(
          recordedItem('base-sepolia-proofmode-offchain-shifted.json'),
        );

        expect(result['eventTime'], null);
        expect(result['extras'], containsPair('event_timestamp', '0'));
        expect(eventTimeIssues(result), isEmpty);
        expectInvariants(result);
      });

      // The unit of an integer comes from its digit count; each unit's first
      // and last count are here. Exactly 4 digits is a year.
      for (final (value, eventTime, unit) in [
        ('999', 999, null),
        ('2025', seconds('2025-01-01T00:00:00Z'), 'year'),
        ('1000', seconds('1000-01-01T00:00:00Z'), 'year'),
        ('9999', seconds('9999-01-01T00:00:00Z'), 'year'),
        ('10000', 10000, null),
        ('99999999999', 99999999999, null),
        ('100000000000', 100000000, 'milliseconds'),
        ('99999999999999', 99999999999, 'milliseconds'),
        ('100000000000000', 100000000, 'microseconds'),
        ('99999999999999999', 99999999999, 'microseconds'),
        ('100000000000000000', 100000000, 'nanoseconds'),
        ('1794952795591999999', 1794952795, 'nanoseconds'),
      ]) {
        test('the integer $value is read as ${unit ?? 'seconds'}', () {
          final result = withEventTime(value, type: 'uint256');

          expect(result['eventTime'], eventTime);
          expect(eventTimeIssues(result), [
            if (unit != null)
              ('event_time_read_as_$unit', 'event_timestamp', null),
          ]);
          expectInvariants(result);
        });
      }

      test('a negative integer is seconds, whatever its digit count', () {
        for (final value in ['-1', '-2025', '-17949527955']) {
          final result = withEventTime(value, type: 'int256');

          expect(result['eventTime'], int.parse(value), reason: value);
          expect(eventTimeIssues(result), isEmpty, reason: value);
        }
      });

      test('an integer is read at any width', () {
        for (final type in ['uint32', 'uint64', 'int64', 'uint256']) {
          final result = withEventTime('1774033116', type: type);

          expect(result['eventTime'], 1774033116, reason: type);
        }
      });

      test('the only limit is what a timestamptz holds: 4714-11-24 BC to the '
          'end of 294276', () {
        for (final (value, type, eventTime) in [
          ('-210866803200', 'int256', -210866803200),
          ('9224318015999999999999', 'uint256', 9224318015999),
        ]) {
          expect(
            withEventTime(value, type: type)['eventTime'],
            eventTime,
            reason: value,
          );
        }
        for (final (value, type) in [
          ('-210866803201', 'int256'),
          ('9224318016000000000000', 'uint256'),
          ('1${'0' * 70}', 'uint256'),
        ]) {
          final result = withEventTime(value, type: type);

          expect(result['eventTime'], null, reason: value);
          expect(eventTimeIssues(result), [
            ('event_time_unreadable', 'event_timestamp', 'out_of_range'),
          ], reason: value);
        }
      });

      test('a numeric string follows the integer rules, trimmed', () {
        for (final (value, eventTime, code) in [
          (' 1774033116 ', 1774033116, null),
          ('1774033116000', 1774033116, 'event_time_read_as_milliseconds'),
          ('-5', -5, null),
          ('0', null, null),
        ]) {
          final result = withEventTime(value);

          expect(result['eventTime'], eventTime, reason: value);
          expect(eventTimeIssues(result), [
            if (code != null) (code, 'event_timestamp', null),
          ], reason: value);
        }
      });

      test('a decimal string is seconds, rounded down', () {
        for (final (value, eventTime) in [
          ('1774033116.9', 1774033116),
          ('1774033116000.5', 1774033116000),
          ('-1.5', -2),
          ('-1.0', -1),
        ]) {
          final result = withEventTime(value);

          expect(result['eventTime'], eventTime, reason: value);
          expect(eventTimeIssues(result), isEmpty, reason: value);
        }
      });

      test('a decimal zero is unset, like an integer zero: no event time '
          'and no issue', () {
        for (final value in ['0.0', '0.000', '-0.0', '00.00']) {
          final result = withEventTime(value);

          expect(result['eventTime'], null, reason: value);
          expect(eventTimeIssues(result), isEmpty, reason: value);
        }
      });

      test('a digit run too long for any unit to bring into range is '
          'out_of_range, read in linear time', () {
        final long = '1' * 300000;
        for (final value in [long, '-$long', '$long.5', '1${'0' * 25}']) {
          final watch = Stopwatch()..start();
          final result = withEventTime(value);

          expect(watch.elapsed, lessThan(const Duration(seconds: 1)));
          expect(result['eventTime'], null);
          expect(eventTimeIssues(result), [
            ('event_time_unreadable', 'event_timestamp', 'out_of_range'),
          ]);
        }
      });

      test('leading zeros do not count toward a digit run\'s length', () {
        expect(
          withEventTime('${'0' * 300000}1774033116')['eventTime'],
          1774033116,
        );
        expect(withEventTime('0' * 300000)['eventTime'], null);
        expect(eventTimeIssues(withEventTime('0' * 300000)), isEmpty);
      });

      // Constructed: no real schema repeats a name.
      test('a listed name the schema repeats with a type whose value is not '
          'text is passed over, and the next field is read', () {
        const schema =
            'string lp_version,string srs,string location_type,'
            'string location,string actionDate,string[] actionDate,'
            'uint64 timestamp,bool timestamp,string event_timestamp';
        final base =
            process(recordedItem('sepolia-v0.2.0-geojson-point.json'))['base']
                as Map<String, Object?>;
        final tuple = AbiParameter(
          name: null,
          type: 'tuple',
          components: [
            for (final (index, field) in schema.split(',').indexed)
              AbiParameter(name: 'f$index', type: field.split(' ').first),
          ],
        );
        final data =
            '0x${BytesUtils.toHexString(tuple.abiEncode([
              base['lp_version'],
              base['srs'],
              base['location_type'],
              base['location'],
              '2025-10-31',
              ['2025-10-31'],
              BigInt.from(1774033116),
              true,
              '',
            ]).encoded)}';

        final result = process({'schema': schema, 'data': data});

        expect(result['error'], isNull);
        expect(result['eventTime'], isNull);
        expect(eventTimeIssues(result), isEmpty);
      });

      test('a fraction of a second before 1970 rounds down', () {
        final result = withEventTime('1969-12-31T23:59:59.5Z');

        expect(result['eventTime'], -1);
      });

      // Constructed on schema strings no real schema has: none names more
      // than one of the four fields.
      test('of every listed field, event_timestamp is read, then '
          'eventTimestamp, actionDate and timestamp, and all stay in '
          'extras', () {
        const fields = {
          'timestamp': '1774033004',
          'actionDate': '1774033003',
          'eventTimestamp': '1774033002',
          'event_timestamp': '1774033001',
        };
        for (var i = 0; i < fields.length; i++) {
          final present = Map.fromEntries(fields.entries.take(i + 1));
          final result = process(
            constructed(
              'string lp_version,string srs,string location_type,'
              'string location,${[for (final name in present.keys) 'string $name'].join(',')}',
              present,
            ),
          );

          expect(
            result['eventTime'],
            int.parse(present.values.last),
            reason: '${present.keys}',
          );
          expect(result['extras'], present);
          expect(eventTimeIssues(result), isEmpty);
        }
      });

      test('an unreadable listed field leaves an issue and the next one is '
          'read', () {
        final result = process(
          constructed(
            'string lp_version,string srs,string location_type,'
            'string location,string event_timestamp,string actionDate,'
            'uint64 timestamp',
            {
              'event_timestamp': 'tomorrow',
              'actionDate': '2025-08-04 ~ 2025-10-22',
              'timestamp': '2025',
            },
          ),
        );

        expect(result['eventTime'], seconds('2025-01-01T00:00:00Z'));
        expect(eventTimeIssues(result), [
          ('event_time_unreadable', 'event_timestamp', 'unknown_format'),
          ('event_time_unreadable', 'actionDate', 'date_range'),
          ('event_time_read_as_year', 'timestamp', null),
        ]);
      });

      test('an unset listed field is passed over with no issue', () {
        final result = process(
          constructed(
            'string lp_version,string srs,string location_type,'
            'string location,uint256 event_timestamp,uint256 timestamp',
            {'event_timestamp': '0', 'timestamp': '1774033116'},
          ),
        );

        expect(result['eventTime'], 1774033116);
        expect(eventTimeIssues(result), isEmpty);
      });

      test('a listed field of another type is not read', () {
        // Constructed on the real 0.2 schema string 0xe1ec9a50… with its
        // timestamp typed uint256[] or bytes, which no real schema does.
        for (final (type, value) in [
          ('uint256[]', ['1774033116']),
          ('bytes', '0x01'),
          ('bool', true),
        ]) {
          final result = process(
            constructed(
              'string lp_version,string srs,string location_type,'
              'string location,$type timestamp',
              {'timestamp': value},
            ),
          );

          expect(result['eventTime'], null, reason: type);
          expect(eventTimeIssues(result), isEmpty, reason: type);
          expect(result['extras'], {'timestamp': value}, reason: type);
        }
      });

      test('no event-time issue changes either flag: a compliant record stays '
          'compliant', () {
        for (final value in [
          '1774033116000',
          '1774033116000000',
          '1774033116000000000',
          '2025',
          '2025-10-31',
          '2025-10-31T14:00:00',
          'tomorrow',
          '2025-08-04 ~ 2025-10-22',
          '1${'0' * 70}',
        ]) {
          final result = withEventTime(value);

          expect(result['compliant'], true, reason: value);
          expect(eventTimeIssues(result), hasLength(1), reason: value);
          expectInvariants(result);
        }
      });

      test('a value long before or after the attestation\'s time is read as '
          'it is: no plausibility check', () {
        // The recorded 0.2.0 attestation's time is 1774033128.
        for (final value in ['1', '946684799', '1774119529', '4102444800']) {
          final result = withEventTime(value, type: 'uint256');

          expect(result['eventTime'], int.parse(value), reason: value);
          expect(eventTimeIssues(result), isEmpty, reason: value);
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
              uid: (
                (result['extras'] as Map)['eventTimestamp'],
                result['eventTime'],
              ),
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
          final milliseconds =
              ((result['extras'] as Map)['eventTimestamp'] as String).length >
              10;
          expect(eventTimeIssues(result), [
            if (milliseconds)
              ('event_time_read_as_milliseconds', 'eventTimestamp', null),
          ]);
          expectInvariants(result);
        }
      });

      test('the rules-vs-data sample gives the counts in #39: 37 dates in '
          'actionDate and 12 years in timestamp gain an event time, 16 '
          'actionDate ranges stay without one, and no date-time lacks an '
          'offset', () {
        final sample = rulesVsDataSample();
        final schemas = (sample['schemas'] as Map).cast<String, String>();
        final response = handle({
          'id': 'p1',
          'cmd': 'process',
          'input': {
            'items': [
              for (final attestation
                  in (sample['attestations'] as List).cast<Map>())
                {
                  'schema': schemas[attestation['schema']],
                  'data': attestation['data'],
                },
            ],
          },
        });
        final counts = <(Object?, Object?, Object?, bool), int>{};
        for (final result
            in ((response['result'] as Map)['results'] as List)
                .cast<Map<String, Object?>>()) {
          for (final issue in eventTimeIssues(result)) {
            final (code, field, detail) = issue;
            final key = (code, field, detail, result['eventTime'] != null);
            counts[key] = (counts[key] ?? 0) + 1;
          }
        }

        expect(counts, {
          ('event_time_read_as_date', 'actionDate', null, true): 37,
          ('event_time_read_as_year', 'timestamp', null, true): 12,
          ('event_time_unreadable', 'actionDate', 'date_range', false): 16,
          ('event_time_read_as_milliseconds', 'event_timestamp', null, true):
              513,
          ('event_time_read_as_milliseconds', 'eventTimestamp', null, true): 14,
          ('event_time_read_as_milliseconds', 'timestamp', null, true): 3,
        });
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
        'eventTime': 1748871151,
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
          {
            'code': 'axis_order_differs_from_srs',
            'field': 'srs',
            'detail': null,
          },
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

  // The compliance pass, case by case. Every real attestation that claims a
  // listed version is compliant (the 37 of rules-vs-data), and no real schema
  // mixes base-field names (design §1.2), so no recording has these faults.
  // Each input is built here instead: the values named in the case, ABI-encoded
  // onto a real schema string or onto one with the change the case names.
  // None is a recorded attestation.
  group('the compliance pass on a built record', () {
    test('on a schema that mixes base-field names carries '
        'mixed_base_field_names and is not compliant', () {
      // The 0.2 schema with a 0.1 version field added at the end.
      const schema = '$v02Schema,uint8 specVersion';

      final result = process({
        'schema': schema,
        'data': encodeFields(schema, compliantValues),
      });

      expect(result['base'], compliantValues);
      expect(result['locationValid'], true);
      expect(result['compliant'], false);
      expect(result['issues'], [
        {'code': 'mixed_base_field_names', 'field': null, 'detail': null},
      ]);
      expectInvariants(result);
    });

    /// A record on the 0.2 schema with the compliant values, but for [changes].
    Map<String, Object?> v02Record(Map<String, Object?> changes) => process({
      'schema': v02Schema,
      'data': encodeFields(v02Schema, {...compliantValues, ...changes}),
    });

    // A value that names no system, and a URI that is not an HTTP one.
    for (final srs in ['gps', 'ftp://example.org/crs/4326']) {
      test('claiming 0.2.0 with the srs "$srs" carries '
          'srs_not_an_identifier', () {
        final result = v02Record({'srs': srs});

        expect(complianceIssues(result), [
          {'code': 'srs_not_an_identifier', 'field': 'srs', 'detail': null},
        ]);
        expect(result['compliant'], false);
        expectInvariants(result);
      });
    }

    // An `authority:code` shorthand off the supported SRS list: the design's
    // example, and a spelling of EPSG:4326 the list does not accept.
    for (final srs in ['EPSG:2263', 'epsg:4326']) {
      test('claiming 0.2.0 with the shorthand srs "$srs", which does not '
          'resolve, carries deprecated_srs after unsupported_srs', () {
        final result = v02Record({'srs': srs});

        expect(result['issues'], [
          {'code': 'unsupported_srs', 'field': 'srs', 'detail': null},
          {'code': 'deprecated_srs', 'field': 'srs', 'detail': null},
        ]);
        expect(result['locationValid'], true);
        expect(result['compliant'], false);
        expectInvariants(result);
      });
    }

    test('claiming a version the rule set does not list, with a shorthand srs '
        'that does not resolve, carries no deprecated_srs', () {
      final result = v02Record({'lp_version': '1.0.0', 'srs': 'EPSG:2263'});

      expect(complianceIssues(result), [
        {'code': 'unknown_lp_version', 'field': 'lp_version', 'detail': null},
      ]);
      expectInvariants(result);
    });

    // A URN, an HTTPS URI, an HTTP URI off the supported SRS list (any HTTP
    // URI is an identifier), and each shorthand the list resolves: EPSG:4326,
    // CRS84, Web Mercator and a WGS84 UTM zone.
    for (final srs in [
      'urn:ogc:def:crs:OGC:1.3:CRS84',
      'https://www.opengis.net/def/crs/EPSG/0/4326',
      'http://www.opengis.net/def/crs/EPSG/0/2263',
      'EPSG:4326',
      'CRS:84',
      'EPSG:3857',
      'EPSG:32633',
    ]) {
      test('claiming 0.2.0 with the srs "$srs" is compliant', () {
        final result = v02Record({'srs': srs});

        expect(complianceIssues(result), isEmpty);
        expect(result['compliant'], true);
        expectInvariants(result);
      });
    }

    // `GeoJSON` is a spelling real legacy records use; bare
    // `coordinate-decimal` is in the 0.1 spec's registry but not among the
    // fourteen.
    for (final (type, location) in [
      ('GeoJSON', compliantValues['location']),
      ('coordinate-decimal', '-103.771556, 44.967243'),
    ]) {
      test('claiming 0.2.0 with the location type "$type" carries '
          'location_type_not_in_registry', () {
        final result = v02Record({'location_type': type, 'location': location});

        expect(complianceIssues(result), [
          {
            'code': 'location_type_not_in_registry',
            'field': 'location_type',
            'detail': null,
          },
        ]);
        expect(result['compliant'], false);
        expectInvariants(result);
      });
    }

    // The fourteen compliant location types (GLOSSARY.md, "Location type
    // registry"), each with a value written as the spec writes it.
    const line =
        '{"type":"LineString","coordinates":[[-122.42,37.77],[-122.41,37.78]]}';
    const polygon =
        '{"type":"Polygon","coordinates":[[[-122.42,37.77],[-122.41,37.77],'
        '[-122.41,37.78],[-122.42,37.77]]]}';
    final point = compliantValues['location']!;
    for (final (type, location) in [
      ('coordinate-decimal+lon-lat', '[-122.4194,37.7749]'),
      ('geojson-point', point),
      ('geojson-line', line),
      ('geojson-polygon', polygon),
      ('h3', '8928308280fffff'),
      ('geohash', '9q8yyk8yt'),
      ('wkt', 'POINT(-122.4194 37.7749)'),
      ('address', '1 Dr Carlton B Goodlett Pl, San Francisco, CA'),
      ('scaledCoordinates', '{"x":-1224194,"y":377749,"scale":10000}'),
      ('geojson', point),
      ('point', point),
      ('line', line),
      ('polygon', polygon),
      ('coordinate-decimal+lat-lon', '[37.7749,-122.4194]'),
    ]) {
      test('claiming 0.2.0 with the location type "$type" carries no '
          'compliance issue', () {
        final result = v02Record({'location_type': type, 'location': location});

        expect(complianceIssues(result), isEmpty);
        expectInvariants(result);
      });
    }

    test('claiming 0.2.0 with a coordinate-decimal+lon-lat text pair, not the '
        'JSON array, carries location_not_json_text', () {
      // The pair the 0.2 spec's own EAS appendix writes.
      final result = v02Record({
        'location_type': 'coordinate-decimal+lon-lat',
        'location': '-103.771556, 44.967243',
      });

      expect(complianceIssues(result), [
        {'code': 'location_not_json_text', 'field': 'location', 'detail': null},
      ]);
      expect(result['compliant'], false);
      expectInvariants(result);
    });

    test('claiming 0.2.0 with a location that is not in a string field is not '
        'held to JSON text', () {
      // The 0.2 schema with `location` typed `bytes`, as six real legacy
      // schemas type it, holding the same text pair as UTF-8.
      const schema =
          'string lp_version,string srs,string location_type,bytes location';

      final result = process({
        'schema': schema,
        'data': encodeFields(schema, {
          ...compliantValues,
          'location_type': 'coordinate-decimal+lon-lat',
          'location': utf8.encode('-103.771556, 44.967243'),
        }),
      });

      expect(complianceIssues(result), isEmpty);
      expectInvariants(result);
    });

    test('claiming 0.2.0 on a schema that names the location type '
        'locationType misses a base field, and still carries every later '
        'issue', () {
      // The legacy schema with a 0.2 version field added at the end.
      const schema = '$legacySchema,string lp_version';

      final result = process({
        'schema': schema,
        'data': encodeFields(schema, {
          'lp_version': '0.2.0',
          'srs': 'gps',
          'locationType': 'GeoJSON',
          'location': compliantValues['location'],
        }),
      });

      expect(complianceIssues(result), [
        {
          'code': 'missing_base_field',
          'field': 'location_type',
          'detail': null,
        },
        {'code': 'mixed_base_field_names', 'field': null, 'detail': null},
        {'code': 'srs_not_an_identifier', 'field': 'srs', 'detail': null},
        {
          'code': 'location_type_not_in_registry',
          'field': 'location_type',
          'detail': null,
        },
      ]);
      expect(result['compliant'], false);
      expectInvariants(result);
    });

    test('claiming 0.2.0 on a schema with no location-type field under any '
        'name misses a base field, and no value rule runs on the absent '
        'value', () {
      // The 0.2 schema without its location_type field.
      const schema = 'string lp_version,string srs,string location';

      final result = process({
        'schema': schema,
        'data': encodeFields(schema, compliantValues),
      });

      expect(complianceIssues(result), [
        {
          'code': 'missing_base_field',
          'field': 'location_type',
          'detail': null,
        },
      ]);
      expect(result['compliant'], false);
      expectInvariants(result);
    });

    test('claiming 0.2.0 on a schema with no srs field under any name misses '
        'a base field, and no value rule runs on the absent value', () {
      // The 0.2 schema without its srs field.
      const schema = 'string lp_version,string location_type,string location';

      final result = process({
        'schema': schema,
        'data': encodeFields(schema, compliantValues),
      });

      expect(complianceIssues(result), [
        {'code': 'missing_base_field', 'field': 'srs', 'detail': null},
      ]);
      expect(result['compliant'], false);
      expectInvariants(result);
    });

    for (final version in ['0.2', '0.2.0']) {
      test('claiming $version with two faults carries both issues, not only '
          'the first', () {
        final result = v02Record({
          'lp_version': version,
          'srs': 'gps',
          'location_type': 'coordinate-decimal+lon-lat',
          'location': '-103.771556, 44.967243',
        });

        expect(complianceIssues(result), [
          {'code': 'srs_not_an_identifier', 'field': 'srs', 'detail': null},
          {
            'code': 'location_not_json_text',
            'field': 'location',
            'detail': null,
          },
        ]);
        expect(result['compliant'], false);
        expectInvariants(result);
      });
    }

    test(
      'claiming an unlisted version on a schema that mixes base-field '
      'names carries unknown_lp_version and still mixed_base_field_names',
      () {
        // The 0.2 schema with a 0.1 version field added at the end.
        const schema = '$v02Schema,uint8 specVersion';

        final result = process({
          'schema': schema,
          'data': encodeFields(schema, {
            ...compliantValues,
            'lp_version': '1.0.0',
          }),
        });

        expect(complianceIssues(result), [
          {'code': 'unknown_lp_version', 'field': 'lp_version', 'detail': null},
          {'code': 'mixed_base_field_names', 'field': null, 'detail': null},
        ]);
        expectInvariants(result);
      },
    );

    test('with no version field on a schema that mixes base-field names '
        'misses a base field and still carries mixed_base_field_names', () {
      // The legacy schema with a 0.2 location type field added at the end.
      const schema = '$legacySchema,string location_type';

      final result = process({
        'schema': schema,
        'data': encodeFields(schema, {
          'srs': compliantValues['srs'],
          'location_type': compliantValues['location_type'],
          'location': compliantValues['location'],
        }),
      });

      expect(complianceIssues(result), [
        {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
        {'code': 'mixed_base_field_names', 'field': null, 'detail': null},
      ]);
      expectInvariants(result);
    });
  });
  // No real 0.1 attestation types its version `string` (all 22 hold a `uint8`
  // version of 1), so none is compliant and none is recorded with these
  // values. Each input is built: the values named in the case, ABI-encoded
  // onto the 0.1 EAS appendix's schema string with `specVersion` typed
  // `string`, as V1 requires. None is a recorded attestation.
  group('the 0.1 rule set on a built record', () {
    const v01Schema =
        'string srs,string locationType,string location,string specVersion';
    const v01Values = {
      'srs': 'EPSG:4326',
      'locationType': 'geojson-point',
      'location': '{"type":"Point","coordinates":[-122.4194,37.7749]}',
      'specVersion': '0.1',
    };

    /// A record on the 0.1 schema with the compliant values, but for
    /// [changes].
    Map<String, Object?> v01Record(Map<String, Object?> changes) => process({
      'schema': v01Schema,
      'data': encodeFields(v01Schema, {...v01Values, ...changes}),
    });

    for (final version in ['0.1', '0.1.0']) {
      test('a record claiming $version, attested correctly, is compliant', () {
        final result = v01Record({'specVersion': version});

        expect(result['base'], {
          'lp_version': version,
          'srs': 'EPSG:4326',
          'location_type': 'geojson-point',
          'location': '{"type":"Point","coordinates":[-122.4194,37.7749]}',
        });
        expect(result['extras'], isEmpty);
        expect(complianceIssues(result), isEmpty);
        expect(result['compliant'], true);
        expectInvariants(result);
      });
    }

    test('claiming 0.1 with a shorthand srs that does not resolve is '
        'compliant, with no geometry', () {
      final result = v01Record({'srs': 'EPSG:2263'});

      expect(result['issues'], [
        {'code': 'unsupported_srs', 'field': 'srs', 'detail': null},
      ]);
      expect(result['geometry'], isNull);
      expect(result['compliant'], true);
      expectInvariants(result);
    });

    // The 0.1 Location types page writes a coordinate-decimal location as a
    // text pair (V5): its example, and the same pair latitude first.
    for (final (type, location) in [
      ('coordinate-decimal+lon-lat', '-103.771556, 44.967243'),
      ('coordinate-decimal+lat-lon', '44.967243, -103.771556'),
    ]) {
      test('claiming 0.1 with a $type text pair carries no compliance '
          'issue', () {
        final result = v01Record({'locationType': type, 'location': location});

        expect(complianceIssues(result), isEmpty);
        expectInvariants(result);
      });
    }
  });

  // A record with no version field, or one the rule set does not list, has its
  // other base-field values checked against every listed version, with an
  // issue only where all of them reject the value (ADR 0010). Real legacy
  // records hold `gps` but none holds an off-list shorthand, so each input is
  // built: the values named in the case, ABI-encoded onto the legacy schema
  // `0xba4171c9…` or the 0.2 schema. None is a recorded attestation.
  group('the every-listed-version rule on a built record', () {
    /// A record on the legacy schema with the values of the recorded legacy
    /// attestation `sepolia-legacy-geojson.json`, but for [changes].
    Map<String, Object?> legacyRecord(Map<String, Object?> changes) => process({
      'schema': legacySchema,
      'data': encodeFields(legacySchema, {
        'srs': 'EPSG:4326',
        'locationType': 'geojson',
        'location': '{"type":"Point","coordinates":[-0.1278,51.5074]}',
        ...changes,
      }),
    });

    test('a legacy record with the srs gps carries srs_not_an_identifier '
        'beside missing_base_field', () {
      final result = legacyRecord({'srs': 'gps'});

      expect(complianceIssues(result), [
        {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
        {'code': 'srs_not_an_identifier', 'field': 'srs', 'detail': null},
      ]);
      expect(result['locationValid'], true);
      expect(result['geometry'], isNotNull);
      expectInvariants(result);
    });

    test('a legacy record with the shorthand srs EPSG:2263, which 0.1 accepts, '
        'carries no srs issue', () {
      final result = legacyRecord({'srs': 'EPSG:2263'});

      expect(complianceIssues(result), [
        {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
      ]);
      expectInvariants(result);
    });

    test('a legacy record with two faulty values carries every later issue '
        'beside missing_base_field', () {
      // `GeoJSON` is a spelling real legacy records use.
      final result = legacyRecord({'srs': 'gps', 'locationType': 'GeoJSON'});

      expect(complianceIssues(result), [
        {'code': 'missing_base_field', 'field': 'lp_version', 'detail': null},
        {'code': 'srs_not_an_identifier', 'field': 'srs', 'detail': null},
        {
          'code': 'location_type_not_in_registry',
          'field': 'location_type',
          'detail': null,
        },
      ]);
      expectInvariants(result);
    });

    /// A record on the 0.2 schema claiming `1.0.0`, as ProofMode records do,
    /// with the compliant values but for [changes].
    Map<String, Object?> unlistedRecord(Map<String, Object?> changes) =>
        process({
          'schema': v02Schema,
          'data': encodeFields(v02Schema, {
            ...compliantValues,
            'lp_version': '1.0.0',
            ...changes,
          }),
        });

    test('a record claiming 1.0.0 with two faulty values carries every later '
        'issue beside unknown_lp_version', () {
      final result = unlistedRecord({'srs': 'gps', 'location_type': 'GeoJSON'});

      expect(complianceIssues(result), [
        {'code': 'unknown_lp_version', 'field': 'lp_version', 'detail': null},
        {'code': 'srs_not_an_identifier', 'field': 'srs', 'detail': null},
        {
          'code': 'location_type_not_in_registry',
          'field': 'location_type',
          'detail': null,
        },
      ]);
      expectInvariants(result);
    });

    test('a record claiming 1.0.0 with a coordinate-decimal+lon-lat text pair, '
        'which 0.1 accepts, carries no location_not_json_text', () {
      final result = unlistedRecord({
        'location_type': 'coordinate-decimal+lon-lat',
        'location': '-103.771556, 44.967243',
      });

      expect(complianceIssues(result), [
        {'code': 'unknown_lp_version', 'field': 'lp_version', 'detail': null},
      ]);
      expectInvariants(result);
    });

    test('a real 0.1 record has its uint8 version read, which no listed '
        'version accepts, and its other values checked against every listed '
        'version', () {
      // `uint8 specVersion` 1, `EPSG:4326`, `decimalDegrees`.
      final result = process(recordedItem('sepolia-v0.1-stray-spaces.json'));

      expect(result['base'], containsPair('lp_version', '1'));
      expect(result['extras'], isNot(contains('specVersion')));
      expect(complianceIssues(result), [
        {'code': 'unknown_lp_version', 'field': 'lp_version', 'detail': null},
        {
          'code': 'location_type_not_in_registry',
          'field': 'location_type',
          'detail': null,
        },
      ]);
      expectInvariants(result);
    });
  });

  // Postgres cannot store U+0000 in text or JSON, and no real attestation on an
  // indexable schema is known to hold one, so each input is built here: the
  // recorded compliant 0.2.0 values ABI-encoded onto a real schema string with
  // the one change the case names. None is a recorded attestation.
  group('a built record with U+0000 in a decoded string', () {
    const undecodable = {
      'base': {
        'lp_version': null,
        'srs': null,
        'location_type': null,
        'location': null,
      },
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
    };

    test('in a base field does not decode, and gives undecodable_data', () {
      final result = process({
        'schema': v02Schema,
        'data': encodeFields(v02Schema, {
          ...compliantValues,
          'srs': 'EPSG:4326\u0000',
        }),
      });

      expect(result, undecodable);
      expectInvariants(result);
    });

    test('in an extra, inside an array, does not decode, and gives '
        'undecodable_data', () {
      // The legacy schema, its base fields holding the compliant values.
      final result = process({
        'schema': legacySchema,
        'data': encodeFields(legacySchema, {
          'srs': compliantValues['srs'],
          'locationType': compliantValues['location_type'],
          'location': compliantValues['location'],
          'recipeType': ['ProofMode', 'Proof\u0000Mode'],
        }),
      });

      expect(result, undecodable);
      expectInvariants(result);
    });
  });
}
