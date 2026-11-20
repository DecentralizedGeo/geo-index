import 'dart:convert';
import 'dart:typed_data';

import 'package:blockchain_utils/blockchain_utils.dart';

/// A schema: the three inputs that define it.
typedef Schema = ({String schemaString, String resolver, bool revocable});

/// What `classify-schema` returns.
class ClassifySchemaResult {
  const ClassifySchemaResult({
    required this.uid,
    required this.indexable,
    required this.generation,
    required this.fieldMap,
    required this.problems,
  });

  final String uid;
  final bool indexable;

  /// `legacy`, `0.1` or `0.2`; null when the schema is not indexable.
  final String? generation;

  /// From each base field's current name, and `event_timestamp`, to the
  /// schema's own name for that field, for each one the schema has.
  final Map<String, String> fieldMap;

  /// The codes of the ways the schema departs from the spec.
  final List<String> problems;

  Map<String, Object?> toJson() => {
    'uid': uid,
    'indexable': indexable,
    'generation': generation,
    'fieldMap': fieldMap,
    'problems': problems,
  };
}

/// Classifies a schema by its field names (ADR 0004) and computes its UID.
ClassifySchemaResult classifySchema(Schema schema) {
  final names = fieldNames(schema.schemaString);
  final indexable =
      names.contains('srs') &&
      names.contains('location') &&
      (names.contains('location_type') || names.contains('locationType'));
  return ClassifySchemaResult(
    uid: schemaUid(schema),
    indexable: indexable,
    generation: !indexable
        ? null
        : names.contains('location_type')
        ? '0.2'
        : names.contains('specVersion')
        ? '0.1'
        : 'legacy',
    fieldMap: {
      for (final MapEntry(key: field, value: candidates)
          in _namesByField.entries)
        field: ?candidates.where(names.contains).firstOrNull,
    },
    problems: [if (mixesBaseFieldNames(names)) 'mixed_base_field_names'],
  );
}

/// Whether a schema's field names include base-field names from more than one
/// spec version's naming (ADR 0004).
bool mixesBaseFieldNames(Set<String> names) =>
    _mixedNames.any((pair) => pair.every(names.contains));

/// The names a schema can give each base field and the event timestamp, in the
/// order they are read: a base field's current name before its older one, and
/// the event timestamp's names in the order design §7.3 gives.
const _namesByField = {
  'lp_version': ['lp_version', 'specVersion'],
  'srs': ['srs'],
  'location_type': ['location_type', 'locationType'],
  'location': ['location'],
  'event_timestamp': eventTimestampNames,
};

/// The names a schema can give the event timestamp, in the order design §7.3
/// reads them.
const eventTimestampNames = ['event_timestamp', 'eventTimestamp', 'timestamp'];

/// The pairs of base-field names that come from different spec versions'
/// naming (ADR 0004).
const _mixedNames = [
  ['location_type', 'locationType'],
  ['locationType', 'lp_version'],
  ['location_type', 'specVersion'],
];

/// The field names of a schema string `type name,type name,...`.
Set<String> fieldNames(String schema) => {
  for (final field in schemaFields(schema)) field.name,
};

/// The fields of a schema string `type name,type name,...`, in order. Spaces
/// around a field, or more than one between its type and name, are ignored.
List<({String type, String name})> schemaFields(String schema) => [
  for (final words
      in schema.split(',').map((field) => field.trim().split(RegExp(r'\s+'))))
    (type: words.first, name: words.last),
];

/// The schema UID EAS computes:
/// `keccak256(abi.encodePacked(schema, resolver, revocable))`.
String schemaUid(Schema schema) {
  final packed = Uint8List.fromList([
    ...utf8.encode(schema.schemaString),
    ...BytesUtils.fromHexString(schema.resolver.substring(2)),
    if (schema.revocable) 1 else 0,
  ]);
  return '0x${BytesUtils.toHexString(QuickCrypto.keccack256Hash(packed))}';
}
