import 'dart:convert';

import 'package:blockchain_utils/blockchain_utils.dart';
import 'package:geobase/geobase.dart';
import 'package:on_chain/on_chain.dart';

import 'rule_set.dart';
import 'schema.dart';
import 'srs.dart';

/// A `process` item: an attestation's ABI data and its schema string.
typedef ProcessItem = ({String schemaString, String data});

/// One finding about a record. Its message and the flag it affects are in the
/// issue lookup table, by its code.
class Issue {
  const Issue(this.code, {this.field});

  final String code;

  /// The base field it concerns, or null when it is not about one field.
  final String? field;

  Map<String, Object?> toJson() => {
    'code': code,
    'field': field,
    'detail': null,
  };
}

/// What `process` returns for one item.
class ProcessResult {
  const ProcessResult({
    required this.base,
    required this.geometry,
    required this.sourceSrid,
    required this.locationValid,
    required this.compliant,
    required this.issues,
  });

  /// The four base fields, under their current names, as attested.
  final Map<String, Object?> base;

  /// GeoJSON in CRS84, or null when none is derived.
  final Object? geometry;

  /// The SRID the record's `srs` resolved to, or null.
  final int? sourceSrid;
  final bool locationValid;
  final bool compliant;
  final List<Issue> issues;

  Map<String, Object?> toJson() => {
    'base': base,
    'geometry': geometry,
    'sourceSrid': sourceSrid,
    'locationValid': locationValid,
    'compliant': compliant,
    'issues': [for (final issue in issues) issue.toJson()],
  };
}

/// Decodes an attestation's ABI data against its schema string, then runs the
/// location pass and the compliance pass over it (ADR 0006, ADR 0010).
ProcessResult processAttestation(ProcessItem item) {
  final values = decode(item);
  // A legacy or 0.1 schema names the location type `locationType`.
  final base = {
    'lp_version': values['lp_version'],
    'srs': values['srs'],
    'location_type': values['location_type'] ?? values['locationType'],
    'location': values['location'],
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
  for (final MapEntry(key: field, :value) in base.entries) {
    if (value == null) issues.add(Issue('missing_base_field', field: field));
  }
  final version = base['lp_version'];
  if (version != null && !listedVersionForms.contains(version)) {
    issues.add(const Issue('unknown_lp_version', field: 'lp_version'));
  }

  return ProcessResult(
    base: base,
    geometry: geometry == null
        ? null
        : jsonDecode(geometry.toText(format: GeoJSON.geometry)),
    sourceSrid: system?.srid,
    locationValid: locationValid,
    compliant:
        locationValid &&
        !issues.any((issue) => affects(issue.code) == Affects.compliant),
    issues: issues,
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

/// Decodes ABI data with `on_chain`'s decoder, as a tuple of the schema
/// string's fields, into each field's value by its name.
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
  return {for (final (i, field) in fields.indexed) field.name: values[i]};
}
