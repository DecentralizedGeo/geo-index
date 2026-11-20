import 'rule_set.dart';
import 'schema.dart';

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

/// Answers one NDJSON request object with one response object. A request
/// whose command or input the engine cannot act on gets an `LP_BAD_REQUEST`
/// error response.
Map<String, Object?> handle(Map<String, Object?> request) {
  final id = request['id'];
  try {
    return {'id': id, 'ok': true, 'result': _run(request)};
  } catch (e) {
    // Errors too (a failed cast is a TypeError): a bad request must not stop
    // the engine.
    return {
      'id': id,
      'ok': false,
      'error': {'code': 'LP_BAD_REQUEST', 'message': '$e'},
    };
  }
}

Map<String, Object?> _run(Map<String, Object?> request) {
  switch (request['cmd']) {
    case 'info':
      return const InfoResult().toJson();
    case 'classify-schema':
      final input = request['input'] as Map<String, Object?>;
      return classifySchema(
        input['schema'] as String,
        input['resolver'] as String,
        input['revocable'] as bool,
      ).toJson();
    default:
      throw ArgumentError.value(request['cmd'], 'cmd', 'unknown command');
  }
}
