import 'dart:convert';

import 'process.dart';
import 'rule_set.dart';
import 'schema.dart';
import 'srs.dart';

/// The compliance pass (ADR 0009, ADR 0010): every compliance issue of a
/// record whose data decoded, from its schema's fields and its base fields.
/// It runs every check, whatever an earlier one found.
List<Issue> compliancePass(
  List<({String type, String name})> fields,
  Map<String, Object?> base,
) {
  final issues = <Issue>[];
  final names = {for (final field in fields) field.name};
  final version = base['lp_version'];
  final spec = listedVersion(version);
  for (final MapEntry(key: field, :value) in base.entries) {
    // A field the schema has under another version's name is missing under
    // the names of the version the record claims.
    final name = spec?.fieldNames[field];
    if (value == null || name != null && !names.contains(name)) {
      issues.add(Issue('missing_base_field', field: field));
    }
  }
  if (version != null && spec == null) {
    issues.add(const Issue('unknown_lp_version', field: 'lp_version'));
  }
  if (mixesBaseFieldNames(names)) {
    issues.add(const Issue('mixed_base_field_names'));
  }
  // A record is judged by the rules of the version it claims, on the base
  // fields that have a value (design §7.3).
  if (spec != null) {
    final srs = base['srs'];
    if (srs != null && !isSrsIdentifier(srs)) {
      issues.add(const Issue('srs_not_an_identifier', field: 'srs'));
    } else if (isSrsShorthand(srs) && !supportedSrs.containsKey(srs)) {
      // Shorthand is accepted where it resolves on the supported SRS list.
      issues.add(const Issue('deprecated_srs', field: 'srs'));
    }
    final locationType = base['location_type'];
    if (locationType != null) {
      if (!spec.locationTypes.contains(locationType)) {
        issues.add(
          const Issue('location_type_not_in_registry', field: 'location_type'),
        );
      } else if (!spec.textLocationTypes.contains(locationType) &&
          fields.contains((type: 'string', name: 'location')) &&
          !_isJsonText(base['location'] as String)) {
        issues.add(const Issue('location_not_json_text', field: 'location'));
      }
    }
  }
  return issues;
}

bool _isJsonText(String text) {
  try {
    jsonDecode(text);
    return true;
  } on FormatException {
    return false;
  }
}
