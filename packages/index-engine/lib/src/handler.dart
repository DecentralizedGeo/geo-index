import 'process.dart';
import 'rule_set.dart';
import 'schema.dart';

/// The engine's own version.
const engineVersion = '0.1.0';

/// What `info` returns.
class InfoResult {
  const InfoResult({
    required this.engineVersion,
    required this.rulesVersion,
    required this.specVersions,
    required this.issues,
  });

  final String engineVersion;
  final String rulesVersion;
  final List<String> specVersions;
  final List<IssueKind> issues;

  Map<String, Object?> toJson() => {
    'engineVersion': engineVersion,
    'rulesVersion': rulesVersion,
    'specVersions': specVersions,
    'issues': [for (final kind in issues) kind.toJson()],
  };
}

/// This engine's `info`.
const info = InfoResult(
  engineVersion: engineVersion,
  rulesVersion: rulesVersion,
  specVersions: specVersions,
  issues: issueKinds,
);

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
      return info.toJson();
    case 'classify-schema':
      final input = request['input'] as Map<String, Object?>;
      return classifySchema((
        schemaString: input['schema'] as String,
        resolver: input['resolver'] as String,
        revocable: input['revocable'] as bool,
      )).toJson();
    case 'process':
      final input = request['input'] as Map<String, Object?>;
      return {
        'results': [
          for (final item in (input['items'] as List).cast<Map>())
            processAttestation((
              schemaString: item['schema'] as String,
              data: item['data'] as String,
              time: item['time'] as int,
            )).toJson(),
        ],
      };
    default:
      throw ArgumentError.value(request['cmd'], 'cmd', 'unknown command');
  }
}
