import 'dart:convert';

import 'package:blockchain_utils/blockchain_utils.dart';
import 'package:on_chain/on_chain.dart';
// The decoder's address type is not exported from the main entry point.
import 'package:on_chain/solidity/address/core.dart';

import 'rule_set.dart';
import 'schema.dart';

/// A `process` item: an attestation's data and its schema string. The data is
/// ABI hex, or the signed package of an offchain attestation.
typedef ProcessItem = ({String schemaString, String data});

/// What `process` returns about a signed package: the package exactly as
/// received, the ABI data in its `sig.message.data`, and the chain id its
/// signed domain names.
typedef SignedPackage = ({
  String signedPackage,
  String dataHex,
  int domainChainId,
});

/// One finding about a record. Its message and the flag it affects are in the
/// issue lookup table, by its code.
class Issue {
  const Issue(this.code, {this.field, this.detail});

  final String code;

  /// The base field it concerns, or null when it is not about one field.
  final String? field;

  /// A value specific to the record, such as an `LP_*` code, or null.
  final String? detail;

  Map<String, Object?> toJson() => {
    'code': code,
    'field': field,
    'detail': detail,
  };
}

/// What `process` returns for one item.
class ProcessResult {
  const ProcessResult({
    required this.base,
    required this.extras,
    required this.geometry,
    required this.sourceSrid,
    required this.locationValid,
    required this.compliant,
    required this.issues,
    required this.package,
  });

  /// The four base fields, under their current names, as attested.
  final Map<String, Object?> base;

  /// Every other decoded field, by the schema's own name, in JSON-safe form.
  final Map<String, Object?> extras;

  /// GeoJSON in CRS84, or null when none is derived.
  final Object? geometry;

  /// The SRID the record's `srs` resolved to, or null.
  final int? sourceSrid;
  final bool locationValid;
  final bool compliant;
  final List<Issue> issues;

  /// Null when the data was ABI hex.
  final SignedPackage? package;

  Map<String, Object?> toJson() => {
    'base': base,
    'extras': extras,
    'geometry': geometry,
    'sourceSrid': sourceSrid,
    'locationValid': locationValid,
    'compliant': compliant,
    'issues': [for (final issue in issues) issue.toJson()],
    if (package case final package?) ...{
      'dataHex': package.dataHex,
      'signedPackage': package.signedPackage,
      'domainChainId': package.domainChainId,
    },
  };
}

/// Decodes an attestation's ABI data against its schema string, then runs the
/// location pass and the compliance pass over it (ADR 0006, ADR 0010).
ProcessResult processAttestation(ProcessItem item) {
  final package = _signedPackage(item.data);
  final Map<String, Object?> values;
  try {
    values = decode((
      schemaString: item.schemaString,
      data: package?.dataHex ?? item.data,
    ));
  } catch (_) {
    // The decoder throws `Error`s as well as exceptions on data that does not
    // fit the schema. Neither pass runs on such a record (ADR 0003).
    return ProcessResult(
      base: const {
        'lp_version': null,
        'srs': null,
        'location_type': null,
        'location': null,
      },
      extras: {},
      geometry: null,
      sourceSrid: null,
      locationValid: false,
      compliant: false,
      issues: const [Issue('undecodable_data', detail: 'LP_INVALID_PAYLOAD')],
      // The raw data is kept (ADR 0003): a package comes back as received.
      package: package,
    );
  }
  // A legacy or 0.1 schema names the location type `locationType`.
  final base = {
    'lp_version': values['lp_version'],
    'srs': values['srs'],
    'location_type': values['location_type'] ?? values['locationType'],
    'location': values['location'],
  };
  final extras = {
    for (final MapEntry(key: name, :value) in values.entries)
      if (!_baseFieldNames.contains(name)) name: value,
  };
  final issues = <Issue>[];

  // The location pass. GeoJSON is longitude first whatever the `srs` says,
  // so it is already CRS84.
  final locationValid = geoJsonLocationTypes.contains(base['location_type']);
  if (!locationValid) {
    issues.add(
      const Issue('unrecognised_location_type', field: 'location_type'),
    );
  }

  // The compliance pass.
  for (final MapEntry(key: field, :value) in base.entries) {
    if (value == null) issues.add(Issue('missing_base_field', field: field));
  }
  final version = base['lp_version'];
  if (version != null && !listedVersionForms.contains(version)) {
    issues.add(const Issue('unknown_lp_version', field: 'lp_version'));
  }

  return ProcessResult(
    base: base,
    extras: extras,
    geometry: locationValid ? jsonDecode(base['location'] as String) : null,
    sourceSrid: 4326,
    locationValid: locationValid,
    compliant:
        locationValid &&
        !issues.any((issue) => affects(issue.code) == Affects.compliant),
    issues: issues,
    package: package,
  );
}

/// Reads data that is a signed package, as EAS Scan returns an offchain
/// attestation's; null for ABI hex.
SignedPackage? _signedPackage(String data) {
  if (!data.startsWith('{')) return null;
  final sig = (jsonDecode(data) as Map<String, Object?>)['sig'] as Map;
  return (
    signedPackage: data,
    dataHex: (sig['message'] as Map)['data'] as String,
    // EAS tools write the chain id as a decimal string.
    domainChainId: int.parse((sig['domain'] as Map)['chainId'] as String),
  );
}

/// The names a schema may give a base field.
const _baseFieldNames = {
  'lp_version',
  'srs',
  'location_type',
  'locationType',
  'location',
};

/// Decodes ABI data with `on_chain`'s decoder, as a tuple of the schema
/// string's fields, into each field's value by its name, in JSON-safe form.
Map<String, Object?> decode(ProcessItem item) {
  final fields = schemaFields(item.schemaString);
  final tuple = AbiParameter(
    name: null,
    type: 'tuple',
    components: [
      for (final field in fields)
        AbiParameter(name: field.name, type: field.type),
    ],
  );
  final values =
      tuple.decode(BytesUtils.fromHexString(item.data)).result as List;
  return {
    for (final (i, field) in fields.indexed) field.name: _jsonSafe(values[i]),
  };
}

/// A decoded value in JSON-safe form: integers as decimal strings, bytes and
/// addresses as lower-case `0x` hex, arrays element by element.
Object? _jsonSafe(Object? value) => switch (value) {
  BigInt() => value.toString(),
  SolidityAddress() => '0x${BytesUtils.toHexString(value.toBytes())}',
  List<int>() => '0x${BytesUtils.toHexString(value)}',
  List() => [for (final element in value) _jsonSafe(element)],
  _ => value,
};
