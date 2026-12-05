import 'dart:convert';
import 'dart:io';

import 'package:index_engine/index_engine.dart';
import 'package:test/test.dart';

/// The rows of a tab-separated file in the repo, each split into its columns.
List<List<String>> tsvRows(String path) => [
  for (final line in File(path).readAsLinesSync())
    if (line.isNotEmpty) line.split('\t'),
];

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

    test('gives every issue code once, with a message and the flag it '
        'affects', () {
      final response = handle({'id': 'a2', 'cmd': 'info', 'input': {}});

      final issues =
          (response['result'] as Map<String, Object?>)['issues'] as List;
      // The issue lookup table of design §7.3, without the v2 code
      // `signature_failed`.
      expect(
        [for (final kind in issues) ((kind as Map)['code'], kind['affects'])],
        unorderedEquals([
          ('engine_error', 'location_valid'),
          ('undecodable_data', 'location_valid'),
          ('unfetchable_data', 'location_valid'),
          ('unrecognised_location_type', 'location_valid'),
          ('invalid_location', 'location_valid'),
          ('missing_base_field', 'compliant'),
          ('unknown_lp_version', 'compliant'),
          ('mixed_base_field_names', 'compliant'),
          ('deprecated_srs', 'compliant'),
          ('srs_not_an_identifier', 'compliant'),
          ('location_type_not_in_registry', 'compliant'),
          ('location_not_json_text', 'compliant'),
          ('location_wrapped_in_feature', 'compliant'),
          ('unsupported_srs', 'none'),
          ('srs_contradicts_values', 'none'),
          ('axis_order_unknown', 'none'),
          ('axis_order_differs_from_srs', 'none'),
          ('event_time_read_as_milliseconds', 'none'),
          ('event_time_read_as_microseconds', 'none'),
          ('event_time_read_as_nanoseconds', 'none'),
          ('event_time_read_as_year', 'none'),
          ('event_time_read_as_date', 'none'),
          ('event_time_assumed_utc', 'none'),
          ('event_time_unreadable', 'none'),
          ('chain_mismatch', 'none'),
        ]),
      );
      for (final kind in issues) {
        expect((kind as Map)['message'], isNotEmpty, reason: '$kind');
      }
    });

    test('gives the event-time issues the messages of #39', () {
      final response = handle({'id': 'a3', 'cmd': 'info', 'input': {}});

      final issues =
          (response['result'] as Map<String, Object?>)['issues'] as List;
      expect(
        {
          for (final kind in issues.cast<Map>())
            if ((kind['code'] as String).startsWith('event_time'))
              kind['code']: kind['message'],
        },
        {
          'event_time_read_as_milliseconds':
              'The event time was read from a value in milliseconds, by its '
              'size.',
          'event_time_read_as_microseconds':
              'The event time was read from a value in microseconds, by its '
              'size.',
          'event_time_read_as_nanoseconds':
              'The event time was read from a value in nanoseconds, by its '
              'size.',
          'event_time_read_as_year':
              'The event time was read from a year alone, as 00:00 UTC on 1 '
              'January of that year.',
          'event_time_read_as_date':
              'The event time was read from a date alone, as 00:00 UTC on that '
              'date.',
          'event_time_assumed_utc':
              'The event time was read from a date and time with no UTC '
              'offset, as UTC.',
          'event_time_unreadable':
              'An event-time field holds a value the index does not read, so '
              'it was skipped.',
        },
      );
    });

    test('lists unfetchable_data, which Node raises', () {
      final response = handle({'id': 'a3', 'cmd': 'info', 'input': {}});

      final result = response['result'] as Map<String, Object?>;
      expect(
        result['issues'],
        anyElement(
          equals({
            'code': 'unfetchable_data',
            'message': "EAS Scan could not return the item's data.",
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
        'fieldMap': {
          'lp_version': 'lp_version',
          'srs': 'srs',
          'location_type': 'location_type',
          'location': 'location',
        },
        'problems': <Object?>[],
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
        'fieldMap': {
          'lp_version': 'specVersion',
          'srs': 'srs',
          'location_type': 'locationType',
          'location': 'location',
        },
        'problems': <Object?>[],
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
        'fieldMap': {
          'srs': 'srs',
          'location_type': 'locationType',
          'location': 'location',
        },
        'problems': <Object?>[],
      });
    });

    test('the field map names no event-time field: which one gives the '
        'event time depends on each record\'s values', () {
      // The ProofMode schema.
      final result = classify(
        'string lp_version,string srs,string location_type,string location,uint256 event_timestamp,string recipe_type,string recipe_payload,string media_type,string media_data,string memo',
      );
      expect(result['fieldMap'], {
        'lp_version': 'lp_version',
        'srs': 'srs',
        'location_type': 'location_type',
        'location': 'location',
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
        'fieldMap': <String, Object?>{},
        'problems': <Object?>[],
      });
    });

    // The three ways a schema's base-field names can come from more than one
    // spec version (ADR 0004). No real schema mixes names (design §1.2), so
    // each string is a real one from Sepolia's EAS Scan with the named field
    // added at the end: the 0.2 schema `0x3902cc7b…` and the legacy schema
    // `0xba4171c9…`. Each mixes one pair of names only, and keeps the
    // generation ADR 0004's rule gives.
    const legacy =
        'uint256 eventTimestamp,string srs,string locationType,string location,string[] recipeType,bytes[] recipePayload,string[] mediaType,string[] mediaData,string memo';
    const v02 =
        'string lp_version,string srs,string location_type,string location';
    for (final (name, schema, generation) in [
      (
        'location_type with locationType',
        '$legacy,string location_type',
        '0.2',
      ),
      ('locationType with lp_version', '$legacy,string lp_version', 'legacy'),
      ('location_type with specVersion', '$v02,uint8 specVersion', '0.2'),
    ]) {
      test('$name gives the problem mixed_base_field_names', () {
        final result = classify(schema);

        expect(result['generation'], generation);
        expect(result['problems'], ['mixed_base_field_names']);
      });
    }

    // Every schema string of the EAS crawl's research sample, with the
    // indexable and generation columns the rules-vs-data review gave each row
    // by ADR 0004's field-name rule (`indexable.tsv`, the same rows in order).
    final crawl = tsvRows('../../docs/research/eas-crawl/classified.tsv');
    final review = tsvRows(
      '../../docs/review/rules-vs-data/indexable.tsv',
    ).skip(1).toList();
    for (final (i, row) in crawl.indexed) {
      final (chain, uid, schema) = (row[0], row[1], row[5]);
      test('classifies $chain $uid as the research sample does', () {
        final [_, reviewUid, _, _, indexable, _, generation, ...] = review[i];
        expect(reviewUid, uid);

        final result = classify(schema);

        expect(result['indexable'], indexable == 'true');
        expect(result['generation'], generation == 'none' ? null : generation);
      });
    }

    // The two legacy schemas of the sample with stray spaces after commas,
    // under the resolver and revocable Sepolia's EAS Scan gives them.
    final sepoliaPage =
        jsonDecode(
              File(
                '../../test/fixtures/eas-scan/sepolia-schema-page.json',
              ).readAsStringSync(),
            )['data']['schemata']
            as List;
    for (final uid in [
      '0x1ca39632a67432a17cd3dc8c5c3922d6b7302f095a883fc0386d10d1e63e6c59',
      '0x2df21f77b30d84e272e2207eb533c9bc085d7d0d75911ac9f187f07128fa2dae',
    ]) {
      test('a schema string with stray spaces parses and has the UID EAS '
          'gives, $uid', () {
        final schema = crawl.firstWhere((row) => row[1] == uid)[5];
        final onSepolia = sepoliaPage.firstWhere((s) => s['schema'] == schema);

        final result = classify(
          schema,
          resolver: onSepolia['resolver'] as String,
          revocable: onSepolia['revocable'] as bool,
        );

        expect(result, containsPair('uid', uid));
        expect(result, containsPair('indexable', true));
        expect(result, containsPair('generation', 'legacy'));
      });
    }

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
