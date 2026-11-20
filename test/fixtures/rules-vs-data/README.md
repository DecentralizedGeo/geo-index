# The rules-vs-data sample, as raw data

**BUILT, not recorded.** `sample.json.gz` holds the 1,742 attestations of the [2026-11-18 rules-vs-data review](../../../docs/review/2026-11-18-rules-vs-data.md), each as the raw ABI data it was built back into. `packages/index-engine/tool/build_rules_vs_data_sample.dart` builds it, with no network fetch, from two files of that review: [`samples.ndjson`](../../../docs/review/rules-vs-data/samples.ndjson), the decoded field values EAS Scan returned for each attestation, and [`indexable.tsv`](../../../docs/review/rules-vs-data/indexable.tsv), each schema's string. To rebuild it, run `dart run tool/build_rules_vs_data_sample.dart` in `packages/index-engine`; the output is the same byte for byte.

The file is gzipped JSON: `schemas` maps each schema UID to its string, and `attestations` lists each attestation with its chain id, schema UID, UID, `time`, whether it is offchain, and `data`.

How each attestation's `data` was built:

- Its decoded fields are ABI-encoded against its schema string with the `on_chain` tuple encoder that `location_protocol`'s `AbiEncoder` calls. `AbiEncoder` itself writes only the 0.2 field order and refuses a version that is not `major.minor.patch` (such as `0.2`), so it serves as a check: on every attestation it takes, its bytes are the same.
- The review kept only the base fields, the version and the event-timestamp fields. Every other field (`recipeType`, `memo`, `voteId` and so on) holds its type's empty value: `''`, zero, `false`, empty bytes or an empty array.
- The 135 attestations EAS Scan could not decode hold `0x`, which decodes against no schema. The review kept their raw data only by attester, not by UID.
- Each schema UID was checked to hash from its string with no resolver, revocable, as every schema the review read was.

`test/service/rules-vs-data.test.ts` replays the sample through the fake EAS Scan (`test/support/fake-eas-scan.ts`, its `served` attestations). Each chain's schema page lists the sample's schemas on that chain whose string holds `srs` and `location`, as EAS Scan's query would return; the fake answers each attestation page from the sample by its schema, cursor and size. Each attestation keeps its UID, `time` (also its `timeCreated`) and data. Its attester and recipient are the zero address, its `refUID` and onchain `txid` the zero hash, and it is revocable and unrevoked, unexpired. An offchain attestation has an empty `txid`, as EAS Scan gives it, but its `data` is ABI hex, not its signed package, which the review did not keep.

The ProofMode reference fixture stays `../eas-scan/base-sepolia-proofmode-offchain.json`.
