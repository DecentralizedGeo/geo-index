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
  });

  final String uid;
  final bool indexable;

  /// `legacy`, `0.1` or `0.2`; null when the schema is not indexable.
  final String? generation;

  Map<String, Object?> toJson() => {
    'uid': uid,
    'indexable': indexable,
    'generation': generation,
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
  );
}

/// The field names of a schema string `type name,type name,...`.
Set<String> fieldNames(String schema) => {
  for (final field in schema.split(',')) field.split(RegExp(r'\s+')).last,
};

/// The fields of a schema string `type name,type name,...`, in order.
List<({String type, String name})> schemaFields(String schema) => [
  for (final field in schema.split(','))
    (type: field.split(' ').first, name: field.split(' ').last),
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
