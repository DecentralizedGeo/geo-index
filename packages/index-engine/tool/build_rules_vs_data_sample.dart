// Builds test/fixtures/rules-vs-data/sample.json.gz from the 2026-11-18
// rules-vs-data review's sample (docs/review/rules-vs-data/): each of its 1,742
// attestations as raw ABI data, re-encoded from its decoded fields against its
// schema string. No network fetch. Run from packages/index-engine:
//
//   dart run tool/build_rules_vs_data_sample.dart
import 'dart:convert';
import 'dart:io';

import 'package:blockchain_utils/blockchain_utils.dart';
import 'package:index_engine/index_engine.dart';
import 'package:location_protocol/location_protocol.dart';
import 'package:on_chain/on_chain.dart';

const _review = '../../docs/review/rules-vs-data';
const _out = '../../test/fixtures/rules-vs-data/sample.json.gz';

/// The sample's chain names, as EAS Scan hosts, to chain ids.
const _chainIds = {
  'easscan.org': 1,
  'optimism': 10,
  'base': 8453,
  'arbitrum': 42161,
  'celo': 42220,
  'base-sepolia': 84532,
  'sepolia': 11155111,
  'optimism-sepolia': 11155420,
};

/// The 0.2 base fields, in the order `AbiEncoder` writes them.
const _lpFields = [
  'string lp_version',
  'string srs',
  'string location_type',
  'string location',
];

/// Every schema the review read had no resolver and was revocable.
const _resolver = '0x0000000000000000000000000000000000000000';

void main() {
  final schemaStrings = {
    for (final row in File(
      '$_review/indexable.tsv',
    ).readAsLinesSync().skip(1).map((line) => line.split('\t')))
      '${row[0]} ${row[1]}': row[10],
  };
  final schemas = <String, String>{};
  final attestations = <Map<String, Object?>>[];
  for (final line in File('$_review/samples.ndjson').readAsLinesSync()) {
    final row = jsonDecode(line) as Map<String, Object?>;
    final uid = row['schema'] as String;
    final schema = schemaStrings['${row['chain']} $uid']!;
    final classified = handle({
      'id': 'c',
      'cmd': 'classify-schema',
      'input': {'schema': schema, 'resolver': _resolver, 'revocable': true},
    });
    if ((classified['result'] as Map)['uid'] != uid) {
      throw StateError('$uid does not hash from its schema string');
    }
    schemas[uid] = schema;
    attestations.add({
      'chainId': _chainIds[row['chain']],
      'schema': uid,
      'uid': row['uid'],
      'time': row['time'],
      'offchain': row['offchain'],
      // EAS Scan decoded nothing from these; any data that does not decode
      // stands for them.
      'data': row['undecoded'] == true
          ? '0x'
          : _encode(schema, (row['f'] as Map).cast()),
    });
  }
  File(_out)
    ..createSync(recursive: true)
    ..writeAsBytesSync(
      gzip.encode(
        utf8.encode(
          jsonEncode({'schemas': schemas, 'attestations': attestations}),
        ),
      ),
    );
}

/// ABI-encodes [values] against [schema] with the `on_chain` tuple encoder
/// that `AbiEncoder` calls. A field the sample did not keep takes its type's
/// empty value. `AbiEncoder` itself writes only the 0.2 field order and
/// refuses a version that is not `major.minor.patch`, so it is used as a check:
/// where it takes a record, its bytes must be the same.
String _encode(String schema, Map<String, Object?> values) {
  final fields = [
    for (final words
        in schema.split(',').map((field) => field.trim().split(RegExp(r'\s+'))))
      (type: words.first, name: words.last),
  ];
  Object? value(({String type, String name}) field) =>
      _encoderValue(field.type, values[field.name]);
  final bytes = AbiParameter(
    name: null,
    type: 'tuple',
    components: [
      for (final field in fields)
        AbiParameter(name: field.name, type: field.type),
    ],
  ).abiEncode([for (final field in fields) value(field)]).encoded;
  if ([
        for (final field in fields.take(4)) '${field.type} ${field.name}',
      ].join(',') ==
      _lpFields.join(',')) {
    final rest = fields.skip(4).toList();
    final List<int> encoded;
    try {
      encoded = AbiEncoder.encode(
        schema: SchemaDefinition(
          fields: [
            for (final field in rest)
              SchemaField(type: field.type, name: field.name),
          ],
        ),
        lpPayload: LPPayload(
          lpVersion: values['lp_version'] as String,
          srs: values['srs'] as String,
          locationType: values['location_type'] as String,
          location: values['location'] as String,
          validateLocation: false,
        ),
        userData: {for (final field in rest) field.name: value(field)},
      );
    } on ArgumentError {
      return '0x${BytesUtils.toHexString(bytes)}';
    }
    if (BytesUtils.toHexString(encoded) != BytesUtils.toHexString(bytes)) {
      throw StateError('AbiEncoder disagrees on $values');
    }
  }
  return '0x${BytesUtils.toHexString(bytes)}';
}

/// A decoded value as the encoders take it, or [type]'s empty value when it
/// is null.
Object? _encoderValue(String type, Object? value) {
  if (type.endsWith(']')) {
    final element = type.substring(0, type.lastIndexOf('['));
    return [
      for (final item in value as List? ?? []) _encoderValue(element, item),
    ];
  }
  if (type.startsWith('uint') || type.startsWith('int')) {
    return value == null ? BigInt.zero : BigInt.parse('$value');
  }
  if (type == 'bytes') {
    return BytesUtils.fromHexString(value as String? ?? '0x');
  }
  if (type == 'bool') return value ?? false;
  return value ?? '';
}
