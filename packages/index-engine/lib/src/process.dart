import 'dart:convert';

import 'package:blockchain_utils/blockchain_utils.dart';
import 'package:geobase/geobase.dart';
import 'package:on_chain/on_chain.dart';
// The decoder's address type is not exported from the main entry point.
import 'package:on_chain/solidity/address/core.dart';

import 'cells.dart';
import 'compliance.dart';
import 'coordinates.dart';
import 'event_time.dart';
import 'location.dart';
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
  // from the field the schema's field map names as one.
  final eventTimestampName = eventTimestampField(
    schemaFields(item.schemaString),
  );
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
  final locationTypeKey = locationType is String
      ? locationType.toLowerCase()
      : null;
  final locationField = schemaFields(
    item.schemaString,
  ).where((field) => field.name == 'location').firstOrNull;
  // A location held in `bytes` is read as the UTF-8 text it holds (O4).
  final location = locationField?.type == 'bytes'
      ? _utf8Text(base['location'] as String)
      : base['location'];
  // The location is parsed whether or not its `srs` resolves.
  Geometry? geometry;
  if (locationField?.type == 'address') {
    // An EAS `address` cannot hold a location (D11; design §7.3), so it is not
    // read by its location type.
    issues.add(const Issue('invalid_location', field: 'location'));
  } else if (geoJsonLocationTypes.containsKey(locationTypeKey)) {
    final read = parseGeoJson(location, geoJsonLocationTypes[locationTypeKey]);
    if (read != null && read.wrapped) {
      issues.add(const Issue('location_wrapped_in_feature', field: 'location'));
    }
    // GeoJSON is x then y whatever the `srs` says.
    geometry = _place(read?.shape, base['srs'], system, issues);
    if (read != null) _noteAxisOrder(false, base['srs'], system, issues);
  } else if (locationTypeKey == wktLocationType) {
    // The axis order of WKT is the one its `srs` defines, and latitude first
    // where the `srs` does not resolve.
    final shape = parseWkt(
      location,
      latitudeFirst: system?.latitudeFirst ?? true,
    );
    geometry = _place(shape, base['srs'], system, issues);
  } else if (locationTypeKey == h3LocationType ||
      locationTypeKey == geohashLocationType) {
    // A cell is on the WGS84 globe whatever the `srs` says.
    final read = locationTypeKey == h3LocationType
        ? readH3(location)
        : readGeohash(location);
    if (read == null) {
      issues.add(const Issue('invalid_location', field: 'location'));
    }
    geometry = read?.cell;
  } else if (pairLocationTypes.containsKey(locationTypeKey)) {
    geometry = _placePair(
      parsePair(location),
      pairLocationTypes[locationTypeKey],
      base['srs'],
      system,
      issues,
    );
  } else if (locationTypeKey == pairArrayLocationType) {
    geometry = _placePair(
      parsePairArray(location),
      false,
      base['srs'],
      system,
      issues,
    );
  } else if (locationTypeKey == scaledCoordinatesLocationType) {
    // x is the longitude (D21).
    geometry = _placePair(
      parseScaledCoordinates(location),
      false,
      base['srs'],
      system,
      issues,
    );
  } else if (locationTypeKey == addressLocationType) {
    // Location-valid when not blank (D19), with no geometry until geocoding
    // exists.
    if (location is! String || location.trim().isEmpty) {
      issues.add(const Issue('invalid_location', field: 'location'));
    }
  } else {
    issues.add(
      const Issue('unrecognised_location_type', field: 'location_type'),
    );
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

/// Judges a parsed location, x then y, under its `srs`, and places it in
/// CRS84 where the `srs` resolved to [system]. A location that did not parse,
/// or whose values are out of range, gets `invalid_location` and no geometry.
Geometry? _place(
  Geometry? shape,
  Object? srs,
  SrsSystem? system,
  List<Issue> issues,
) {
  if (shape == null) {
    issues.add(const Issue('invalid_location', field: 'location'));
    return null;
  }
  final projected = system?.projected;
  if (projected != null) return _toCrs84(shape, projected, issues);
  // Values under an EPSG code off the supported SRS list are not checked: the
  // engine does not know its units.
  if (system == null && givesEpsgCode(srs)) return null;
  // The range check: degrees are within ±180 and ±90. Values under an `srs`
  // that cannot be read are read as degrees, to check their range only.
  if (!_within(shape.calculateBounds()!, degreeRange)) {
    issues.add(const Issue('invalid_location', field: 'location'));
    return null;
  }
  return system == null ? null : shape;
}

/// Records `axis_order_differs_from_srs` where a location type that puts
/// latitude first or not, as [latitudeFirst] says, is under an `srs`
/// identifier whose degree axes are in the other order (D8).
void _noteAxisOrder(
  bool latitudeFirst,
  Object? srs,
  SrsSystem? system,
  List<Issue> issues,
) {
  if (system != null &&
      system.projected == null &&
      isSrsIdentifier(srs) &&
      system.latitudeFirst != latitudeFirst) {
    issues.add(const Issue('axis_order_differs_from_srs', field: 'srs'));
  }
}

/// Judges a coordinate pair, latitude first where [latitudeFirst] says so,
/// and places it. Where that is null, only the numbers can prove the order
/// (O5).
Geometry? _placePair(
  (double, double)? pair,
  bool? latitudeFirst,
  Object? srs,
  SrsSystem? system,
  List<Issue> issues,
) {
  if (pair == null) return _place(null, srs, system, issues);
  final (a, b) = pair;
  // A value above 90 can only be the longitude. The index never guesses.
  // Two equal values are the same point in either order.
  if (latitudeFirst == null && a.abs() <= 90 && b.abs() <= 90 && a != b) {
    issues.add(const Issue('axis_order_unknown', field: 'location'));
    return null;
  }
  final position = (latitudeFirst ?? b.abs() > 90) ? [b, a] : [a, b];
  final geometry = _placeDegrees(Point.build(position), srs, system, issues);
  if (latitudeFirst != null) {
    _noteAxisOrder(latitudeFirst, srs, system, issues);
  }
  return geometry;
}

/// Judges a location of a type that is degrees by definition, longitude
/// first, and places it: its range is checked whatever the `srs` (D16).
Geometry? _placeDegrees(
  Point point,
  Object? srs,
  SrsSystem? system,
  List<Issue> issues,
) {
  if (!_within(point.calculateBounds(), degreeRange)) {
    issues.add(const Issue('invalid_location', field: 'location'));
    return null;
  }
  return _place(point, srs, system, issues);
}

/// Places [shape], whose positions are x then y in the [projected] system, in
/// CRS84. Where it cannot, it records the issue that says why and gives no
/// geometry.
Geometry? _toCrs84(
  Geometry shape,
  ({Bounds bounds, Projection toCrs84}) projected,
  List<Issue> issues,
) {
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

/// The text that bytes, as `0x` hex, hold as UTF-8, or null when they hold
/// none.
String? _utf8Text(String hex) {
  try {
    return utf8.decode(BytesUtils.fromHexString(hex));
  } on FormatException {
    return null;
  }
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
