# EAS primary sources (checked 2026-12-05)

Sources: eas-contracts @ e6e9702 (https://github.com/ethereum-attestation-service/eas-contracts), eas-indexing-service @ 9490bfa (https://github.com/ethereum-attestation-service/eas-indexing-service), live https://base.easscan.org/graphql. docs.attest.org is a JS-rendered SPA; fetch returned no content, so no docs claims are made from it.

## 1. Events
Declared in contracts/IEAS.sol:93,100,105,111 and contracts/ISchemaRegistry.sol:24. topic0 computed with ethers `id()` (keccak256 of canonical signature).

| Event | Indexed (topics 1..3) | Non-indexed (data) | topic0 |
|---|---|---|---|
| Attested(address recipient, address attester, bytes32 uid, bytes32 schemaUID) | recipient, attester, schemaUID | uid | 0x8bf46bf4cfd674fa735a3d63ec1c9ad4153f033c290341f3a588b75685141b35 |
| Revoked(same shape) | recipient, attester, schemaUID | uid | 0xf930a6e2523c9cc298691873087a740550b8fc85a0680830414c148ed927f615 |
| RevokedOffchain(address revoker, bytes32 data, uint64 timestamp) | revoker, data, timestamp | none | 0x92a1f7a41a7c585a8b09e25b195e225b1d43248daca46b0faf9e0792777a2229 |
| Timestamped(bytes32 data, uint64 timestamp) | data, timestamp | none | 0x5aafceeb1c7ad58e4a84898bdee37c02c0fc46e7d24e6b60e8209449f183459f |
| Registered(bytes32 uid, address registerer, SchemaRecord schema) (v1.x) | uid, registerer | schema tuple (uid,resolver,revocable,schema) | 0xd0b86852e21f9e5fa4bc3b0cff9757ffe243d50c4b43968a42202153d651ea5e |
| Registered(bytes32 uid, address registerer) (v0.26) | uid?, registerer? (see note) | none | 0x7d917fcbc9a29a9705ff9936ffa599500e4fd902e4486bae317414fe967b307c |

- Emission sites: EAS.sol:478 (Attested), :545 (Revoked), :734 (Timestamped), :750 (RevokedOffchain); SchemaRegistry.sol:39 (Registered).
- Attested/Revoked: uid is NOT indexed, it is in `data` (indexer reads `log.data` as the uid: eas-indexing-service utils.ts, `logs.map((log) => log.data)` in revokeAttestationsFromLogs).
- Version difference: indexer carries two Registered signatures, V1 `Registered(bytes32,address)` and V2 `Registered(bytes32,address,(bytes32,address,bool,string))` (utils.ts:49-51) and subscribes to both (start.ts filter). V1 is the old shape (README lists "Version 0.26" deployments at line 45, 96); the indexer reads uid from topics[1] for both (createSchemasFromLogs). I did not verify which fields of V1 were indexed; the V1 topic0 above is derived from the indexer's signature string only.
- Current repo contract version is 1.4.0 (EAS.sol:81). Attested/Revoked/Timestamped/RevokedOffchain signatures are the same ones the indexer filters on for all chains, so no shape change among them is evident in the indexer.
- OP-stack predeploys: README.md lists EAS 0x4200000000000000000000000000000000000021 and SchemaRegistry 0x4200000000000000000000000000000000000020 (Optimism l.59-62, Base l.79-82, also Soneium, Ink, Unichain, Blast). Base/Optimism predeploy listed as Version 1.0.1 (l.56, 76); a separate 1.2.0 deployment also listed (l.65, 85). Indexer config uses the 0x42..21/20 pair for one chain (chainConfigs.ts:64-65).

## 2. getAttestation and mutability
- `getAttestation(uid)` returns the Attestation struct (EAS.sol:376), including `revocationTime` (set at EAS.sol:540 `attestation.revocationTime = _time()`; creation sets 0 at :442). The indexer destructures it (utils.ts:76-116).
- Onchain revocation emits only `Revoked` (EAS.sol:545). Revoking twice reverts when revocationTime != 0 (:537). The only mutation is that single write of revocationTime; data/expiration/refUID/etc. are never rewritten in EAS.sol (no other writes to the struct found). Confirmed: attestation payload is immutable after creation, only revocationTime changes 0 -> block time.
- Offchain revocation (RevokedOffchain) and Timestamped are separate data/timestamp records, not tied to onchain Attestation structs.

## 3. eas-indexing-service ingestion
- Mechanism: polling `provider.getLogs` in batches of BATCH_SIZE blocks (utils.ts:790-810), from stored `latestAttestationBlockNum`+1 to `provider.getBlockNumber()` (utils.ts:753). Polling interval default 60000 ms (start.ts POLLING_INTERVAL), and additionally `provider.on(filter, ...)` triggers `go()` immediately on any matching log unless DISABLE_LISTENER (start.ts). So it is near-real-time in the code, not strictly 60 s.
- Confirmations / reorgs: none. It queries up to the chain head with no confirmation depth, saves `toBlock` as the cursor (utils.ts ~`updateServiceStatToLastBlock`) and never rewinds. No code path deletes attestations on a reorg (deletes exist only as admin GraphQL mutations, graph.ts:43-44, and schemaName cleanup at utils.ts:605). Dropped-block attestations would persist. (Absence-of-code finding for this repo; the hosted EAS Scan may differ.)
- **timeCreated is wall-clock insert time, not block time**: `timeCreated: dayjs().unix()` at utils.ts:119 (backfill helper) and utils.ts:218 (log path). `time` is the onchain `attestation.time` (utils.ts:~214, `time.toNumber()` / block time). Prisma schema: `time Int`, `timeCreated Int` (prisma/schema.prisma:37-38).
- Implication for the cursor `(timeCreated,id)` strictly-after: timeCreated is monotonic in insertion order per indexer process (second resolution, ties broken by id), so a late-indexed block still gets a LATER timeCreated, which the cursor sees. Skip risk comes only from: same-second inserts straddling a query (mitigated by (timeCreated,id) with inclusive-on-time tie handling) and concurrent batch inserts committing out of order across a single page boundary (createMany batches; rows in one batch share ~same second). Backfilled attestations (revocation-before-attestation path, utils.ts:~300-318) also get insertion-time timeCreated. Hosted EAS Scan may run multiple indexer code versions; this is inferred from the open-source repo only.
- Revocation time: onchain revoke sets `revocationTime = block.timestamp` of the log's block (utils.ts:320-340); offchain revocation sets `revocationTime = rev.timestamp` from topics[3] of RevokedOffchain, only on attestations with isOffchain and attester == tx.from (utils.ts:~515-523). Revocation does not touch `timeCreated`, hence the need for a separate revocationTime sweep.

## 4. GraphQL features
- Live introspection on https://base.easscan.org/graphql: `subscriptionType: null`, mutationType exists (Mutation; admin-authorized in graph.ts). So no GraphQL subscriptions/websockets.
- Response headers: nginx, `Access-Control-Allow-Origin: *`, no rate-limit headers, no API key needed for queries. No webhooks in the indexer repo. docs.attest.org could not be fetched, so documented rate limits are unverified.

## 5. Lag measurement (base.easscan.org, query at wall clock 1796436242 = 2026-12-05 ~02:04 UTC)
Top 5 by timeCreated desc:
| time (block) | timeCreated | timeCreated - time |
|---|---|---|
| 1796436040 | 1796436100 | 60 s |
| 1796436040 | 1796436100 | 60 s |
| 1796436039 | 1796436039 | 0 s |
| 1796436038 | 1796436039 | 1 s |
| 1796436002 | 1796436003 | 1 s |
Newest row was 142 s older (by timeCreated) than the query, 202 s by block time; may just reflect no newer attestations. Observed index lag: 0-1 s typical, one 60 s batch (two rows inserted together, consistent with a polling tick). Only one sample; repeat for a distribution. This also empirically confirms timeCreated != block time (the two diverge).

## 6. Subgraphs
No official EAS subgraph on The Graph or Goldsky found. One web search found only a community subgraph (github.com/eshaan7/subgraph-eas, Studio, last push Dec 2024; https://awesome.ecosyste.ms/projects/github.com%2Feshaan7%2Fsubgraph-eas). Not exhaustive; not verified against docs.attest.org.
