import 'dart:convert';

import 'package:blockchain_utils/blockchain_utils.dart';
import 'package:geobase/geobase.dart';
import 'package:on_chain/on_chain.dart';
// The decoder's address type is not exported from the main entry point.
import 'package:on_chain/solidity/address/core.dart';

import 'compliance.dart';
import 'event_time.dart';
import 'rule_set.dart';
import 'schema.dart';
import 'srs.dart';

/// A `process` item: an attestation's data, its schema string and its time in
/// Unix seconds. The data is ABI hex, or the signed package of an offchain
/// attestation.
typedef ProcessItem = ({String schemaString, String data, int time});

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

  /// The field it concerns, or null when it is not about one field.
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
    required this.eventTimestamp,
    required this.eventTime,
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

  /// The event timestamp as attested, a decimal string, or null when the
  /// schema has none.
  final String? eventTimestamp;

  /// The event time derived from the event timestamp, in Unix seconds, or
  /// null.
  final int? eventTime;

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
    'eventTimestamp': eventTimestamp,
    'eventTime': eventTime,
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
      eventTimestamp: null,
      eventTime: null,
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
  // A legacy or 0.1 schema names the location type `locationType`, and a 0.1
  // schema names the version `specVersion`.
  final base = {
    'lp_version': values['lp_version'] ?? values['specVersion'],
    'srs': values['srs'],
    'location_type': values['location_type'] ?? values['locationType'],
    'location': values['location'],
  };
  // The event timestamp is carried beside the base fields, under one name,
  // from the first integer field the schema names as one.
  final integerFields = {
    for (final field in schemaFields(item.schemaString))
      if (RegExp(r'^u?int\d*$').hasMatch(field.type)) field.name,
  };
  final eventTimestampName = eventTimestampNames
      .where(integerFields.contains)
      .firstOrNull;
  final eventTimestamp = values[eventTimestampName] as String?;
  final extras = {
    for (final MapEntry(key: name, :value) in values.entries)
      if (!_baseFieldNames.contains(name) && name != eventTimestampName)
        name: value,
  };
  final issues = <Issue>[];

  // The location pass: resolve the `srs`, read the location by its type, and
  // place it in CRS84.
  final system = supportedSrs[base['srs']];
  if (system == null) issues.add(const Issue('unsupported_srs', field: 'srs'));
  final locationType = base['location_type'];
  Geometry? geometry;
  if (locationType is! String ||
      !geoJsonLocationTypes.contains(locationType.toLowerCase())) {
    issues.add(
      const Issue('unrecognised_location_type', field: 'location_type'),
    );
  } else if (system != null) {
    // GeoJSON is x then y whatever the `srs` says.
    final shape = GeometryBuilder.parse(
      base['location'] as String,
      format: GeoJSON.geometry,
    );
    geometry = _toCrs84(shape, system, issues);
  }
  final locationValid = !issues.any(
    (issue) => affects(issue.code) == Affects.locationValid,
  );

  // The compliance pass.
  issues.addAll(compliancePass(schemaFields(item.schemaString), base));

  final (:eventTime, issues: eventTimeIssues) = readEventTime(
    eventTimestamp,
    attestationTime: item.time,
  );
  issues.addAll(eventTimeIssues);

  return ProcessResult(
    base: base,
    eventTimestamp: eventTimestamp,
    eventTime: eventTime,
    extras: extras,
    geometry: geometry == null
        ? null
        : jsonDecode(geometry.toText(format: GeoJSON.geometry)),
    sourceSrid: system?.srid,
    locationValid: locationValid,
    compliant:
        locationValid &&
        !issues.any((issue) => affects(issue.code) == Affects.compliant),
    issues: issues,
    package: package,
  );
}

/// Places [shape], whose positions are x then y in [system], in CRS84. Where
/// it cannot, it records the issue that says why and gives no geometry.
Geometry? _toCrs84(Geometry shape, SrsSystem system, List<Issue> issues) {
  final projected = system.projected;
  if (projected == null) return shape;
  final box = shape.calculateBounds()!;
  // Degrees transform without error to a point near 0°N 0°E, so they are
  // caught first (O3).
  if (_within(box, degreeRange)) {
    issues.add(const Issue('srs_contradicts_values', field: 'srs'));
    return null;
  }
  if (!_within(box, projected.bounds)) {
    issues.add(const Issue('invalid_location', field: 'location'));
    return null;
  }
  return shape.project(projected.toCrs84);
}

bool _within(Box box, Bounds bounds) =>
    bounds.minX <= box.minX &&
    box.maxX <= bounds.maxX &&
    bounds.minY <= box.minY &&
    box.maxY <= bounds.maxY;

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
  'specVersion',
  'srs',
  'location_type',
  'locationType',
  'location',
};

/// Decodes ABI data with `on_chain`'s decoder, as a tuple of the schema
/// string's fields, into each field's value by its name, in JSON-safe form.
Map<String, Object?> decode(({String schemaString, String data}) item) {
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
  final decoded = {
    for (final (i, field) in fields.indexed) field.name: _jsonSafe(values[i]),
  };
  // A limit on hostile input (design §14): data with U+0000 in a decoded
  // string does not decode, since Postgres can store it in neither text nor
  // JSON.
  if (decoded.values.any(_holdsNul)) {
    throw const FormatException('U+0000 in a decoded string');
  }
  return decoded;
}

bool _holdsNul(Object? value) => switch (value) {
  String() => value.contains('\u0000'),
  List() => value.any(_holdsNul),
  _ => false,
};

/// A decoded value in JSON-safe form: integers as decimal strings, bytes and
/// addresses as lower-case `0x` hex, arrays element by element.
Object? _jsonSafe(Object? value) => switch (value) {
  BigInt() => value.toString(),
  SolidityAddress() => '0x${BytesUtils.toHexString(value.toBytes())}',
  List<int>() => '0x${BytesUtils.toHexString(value)}',
  List() => [for (final element in value) _jsonSafe(element)],
  _ => value,
};
