import 'package:index_engine/index_engine.dart';
import 'package:test/test.dart';

void main() {
  group('info', () {
    test('lists the spec versions and the issue lookup table', () {
      final response = handle({'id': 'a1', 'cmd': 'info', 'input': {}});

      expect(response['id'], 'a1');
      expect(response['ok'], true);
      final result = response['result'] as Map<String, Object?>;
      expect(result['engineVersion'], isA<String>());
      expect(result['rulesVersion'], isA<String>());
      expect(result['specVersions'], ['0.1', '0.2.0']);
      expect(result['issues'], [
        {
          'code': 'engine_error',
          'message': 'The engine faulted on the item.',
          'affects': 'location_valid',
        },
      ]);
    });
  });
}
