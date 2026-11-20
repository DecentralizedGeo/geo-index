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
      expect(
        result['issues'],
        anyElement(
          equals({
            'code': 'engine_error',
            'message': 'The engine faulted on the item.',
            'affects': 'location_valid',
          }),
        ),
      );
    });
  });

  test('an unknown command is refused', () {
    final response = handle({'id': 'u1', 'cmd': 'nope', 'input': {}});
    expect(response['id'], 'u1');
    expect(response['ok'], false);
    expect(
      (response['error'] as Map<String, Object?>)['code'],
      'LP_BAD_REQUEST',
    );
  });

  group('classify-schema', () {
    Map<String, Object?> classify(
      String schema, {
      String resolver = '0x0000000000000000000000000000000000000000',
      bool revocable = true,
    }) {
      final response = handle({
        'id': 'c1',
        'cmd': 'classify-schema',
        'input': {
          'schema': schema,
          'resolver': resolver,
          'revocable': revocable,
        },
      });
      expect(response['id'], 'c1');
      expect(response['ok'], true, reason: '$response');
      return response['result'] as Map<String, Object?>;
    }

    // Real schema strings and UIDs from Sepolia's EAS Scan, 2026-11-20.
    test('a location_type field makes an indexable schema 0.2', () {
      final result = classify(
        'string lp_version,string srs,string location_type,string location',
      );
      expect(result, {
        'uid':
            '0x3902cc7b8e415eb1ed9ac496431c31c88023cdbde0821cbb81195a8bcf74fffd',
        'indexable': true,
        'generation': '0.2',
      });
    });

    test('locationType with specVersion makes an indexable schema 0.1', () {
      final result = classify(
        'string srs, string locationType, string location, uint8 specVersion',
      );
      expect(result, {
        'uid':
            '0xedd6b005e276227690314960c55a3dc6e088611a709b4fbb4d40c32980640b9a',
        'indexable': true,
        'generation': '0.1',
      });
    });

    test('locationType without specVersion makes an indexable schema legacy', () {
      final result = classify(
        'uint256 eventTimestamp,string srs,string locationType,string location,string[] recipeType,bytes[] recipePayload,string[] mediaType,string[] mediaData,string memo',
      );
      expect(result, {
        'uid':
            '0xba4171c92572b1e4f241d044c32cdf083be9fd946b8766977558ca6378c824e2',
        'indexable': true,
        'generation': 'legacy',
      });
    });

    test('a schema with no srs field is not indexable', () {
      final result = classify(
        'string location, string locationType, uint64 timestamp, string notes, string media',
      );
      expect(result['indexable'], false);
      expect(result['generation'], null);
    });

    test('the UID covers the resolver and revocable', () {
      final result = classify(
        'uint256 taskId,uint256 communityId,address userAddress,uint256 startTime',
        resolver: '0x1C750011570f355B6e9074d9feA4D5a1a915B396',
        revocable: false,
      );
      expect(result, {
        'uid':
            '0x00e9d986e41a943118c3e36b6d5a5cb25c9fef21d73047ee393ea43624bd2335',
        'indexable': false,
        'generation': null,
      });
    });

    test('a request without a schema string is refused', () {
      final response = handle({
        'id': 'c2',
        'cmd': 'classify-schema',
        'input': {'resolver': '0x', 'revocable': true},
      });
      expect(response['id'], 'c2');
      expect(response['ok'], false);
      expect(
        (response['error'] as Map<String, Object?>)['code'],
        'LP_BAD_REQUEST',
      );
    });
  });
}
