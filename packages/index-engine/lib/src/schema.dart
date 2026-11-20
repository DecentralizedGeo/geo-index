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
  final fields = schemaFields(schema.schemaString);
  final names = {for (final field in fields) field.name};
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
      'event_timestamp': ?eventTimestampField(fields),
    },
    problems: [if (mixesBaseFieldNames(names)) 'mixed_base_field_names'],
  );
}

/// Whether a schema's field names include base-field names from more than one
/// spec version's naming (ADR 0004).
bool mixesBaseFieldNames(Set<String> names) =>
    _mixedNames.any((pair) => pair.every(names.contains));

/// The names a schema can give each base field, in the order they are read: a
/// base field's current name before its older one.
const _namesByField = {
  'lp_version': ['lp_version', 'specVersion'],
  'srs': ['srs'],
  'location_type': ['location_type', 'locationType'],
  'location': ['location'],
};

/// The name of a schema's event timestamp field, which `classify-schema` and
/// `process` both read: the first of the event timestamp's names, in the order
/// design §7.3 reads them, that the schema gives an integer field; null when
/// there is none.
String? eventTimestampField(List<({String type, String name})> fields) {
  final integerFields = {
    for (final field in fields)
      if (RegExp(r'^u?int\d*$').hasMatch(field.type)) field.name,
  };
  return _eventTimestampNames.where(integerFields.contains).firstOrNull;
}

/// The names a schema can give the event timestamp, in the order design §7.3
/// reads them.
const _eventTimestampNames = ['event_timestamp', 'eventTimestamp', 'timestamp'];

/// The pairs of base-field names that come from different spec versions'
/// naming (ADR 0004).
const _mixedNames = [
  ['location_type', 'locationType'],
  ['locationType', 'lp_version'],
  ['location_type', 'specVersion'],
];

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
