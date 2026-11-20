import 'rule_set.dart';

/// The engine's own version.
const engineVersion = '0.1.0';

/// What `info` returns.
class InfoResult {
  const InfoResult();

  Map<String, Object?> toJson() => {
    'engineVersion': engineVersion,
    'rulesVersion': rulesVersion,
    'specVersions': specVersions,
    'issues': [for (final kind in issueKinds) kind.toJson()],
  };
}

/// Answers one NDJSON request object with one response object.
Map<String, Object?> handle(Map<String, Object?> request) {
  final id = request['id'];
  switch (request['cmd']) {
    case 'info':
      return {'id': id, 'ok': true, 'result': const InfoResult().toJson()};
  }
  return {};
}
