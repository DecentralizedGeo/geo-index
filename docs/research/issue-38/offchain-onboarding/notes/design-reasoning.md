# Design reasoning, round 1 (senior's working notes)

Raw notes behind `report.md`. Not reviewed; the report is the source.

## What is already decided (do not reopen)

- Design §2.1: offchain intake, `/check`, schema registration and `verify-offchain` are **v2**. v1 already ingests offchain attestations that EAS Scan holds (`type=offchain`, `source=eas_scan`, `signature_status=not_verified`).
- Design §9.3: `POST /v1/attestation/submit`, bare signed package as body, chain = signed domain chainId, verify → find schema (DB, then EAS Scan) → classify → process → insert; refusals: bad signature, unknown schema, non-indexable schema. Repeat returns 200 with existing record. `/check` = dry run.
- Design §9.1: `POST /v1/schema/register` (v2), same rate limit.
- Design §2.2 / §3: public and permanent, no takedown, anyone holding a package may submit, signature is the identity, no accounts.
- Non-goals: offchain revocations EAS Scan does not report, onchain timestamps, expiry handling, IPFS publishing.
- ADR 0005 consequence: a direct submission takes the domain's chain.

So this workstream mostly ratifies §9.3 and fills the gaps it leaves.

## Gaps found in §9.3

1. **Future-dated `time`.** Default list order is newest-first by `time` (§10.1). A signer chooses `time` freely, so a package dated year 2100 sits at the top of `all` and its schema collection forever. Cheap spam lever. Refusing (not storing) a package whose `time` is beyond now + a small skew loses nothing: it can be resubmitted once its time has passed. Decision: refuse with `422 time_in_future`, skew 10 minutes. Flag as an ADR 0003 nuance.
2. **ADR 0003 vs refusals.** ADR 0003 says every attestation on an indexable schema gets a record, flagged never dropped. §9.3 refuses a package whose signature fails. That is consistent only if "a package that does not verify is not an attestation"; nothing written says so. Propose an ADR (0012) that states the refusal rule for submissions, distinct from EAS Scan records (kept, `signature_failed`).
3. **Engine is stateless; who knows EAS addresses?** The chains config lives in Node (`chains.ts`). The verifier must check `verifyingContract` against the supported chain's EAS address. Decision: Node passes the supported chains' `{chainId: easAddress}` with each `verify-offchain` batch; the engine judges. Keeps verification judgement in the engine (ADR 0001), chain facts in their owner.
4. **Insert semantics differ from sync.** Sync upserts (overwrites). Submit is insert-or-return-existing, except it upgrades `signature_status` of an existing unverified EAS Scan record. The shared "store records" path (owned by onchain-listener) needs both modes, or submit keeps its own insert. Flag.
5. **EAS Scan amplification.** An unknown schema UID triggers lookups on every synced chain's EAS Scan. Random UIDs × rate limit = outbound load. Negative-cache unknown schema UIDs for a while; the per-IP limit bounds the rest.
6. **Real client IP behind Coolify's proxy.** A per-IP limit keyed on the proxy address is a global limit. Fastify `trustProxy` must be set to the proxy hop.
7. **Revocation of submitted records.** The v1 sweep reads EAS Scan; a package EAS Scan never saw cannot be found revoked. Offchain revocation is an onchain `revokeOffchain` keyed by revoker. If onchain-listener builds an RPC log listener on the EAS contract, `RevokedOffchain(revoker, uid, timestamp)` is a cheap add (match revoker = attester). Stays a non-goal unless the human lifts it.
8. **Same offchain UID on two chains.** The offchain UID does not include chainId (to confirm in primary sources), so one signer can sign the same message under two domains: two records, two keys. ADR 0005 already handles this.
9. **`chain_mismatch` EAS Scan record + later submission.** EAS Scan record keyed by endpoint chain A, package names chain B. Submitting the package creates a second record under B. Acceptable; note it.
10. **Read API enums.** `src/app.ts` response schema restricts `signature_status` to `not_verified|null`; must widen when verified/failed appear.

## Options for "how users submit"

| Option | Verdict |
|---|---|
| A. Publish to EAS Scan, index picks it up on sync (exists in v1) | Keep; document as path zero. Needs the schema registered onchain on that chain. |
| B. `POST /v1/attestation/submit`, one package | Recommend (already designed). |
| C. Batch: JSON array, ≤30 (one engine batch), per-item results | Defer behind product question on volume (ProofMode backfill?). Cheap later; not YAGNI-safe now. |
| D. Pull from URL / IPFS / arbitrary store | Reject: SSRF, unbounded fetches, a dependency on third-party availability, and the index would be choosing what to trust. IPFS publishing already deferred after v2. |
| E. EAS Scan share-URL form (`#attestation=` zipped base64) | The payload is in the URL fragment, so no fetch is needed. Small convenience; defer, client can decode with the EAS SDK. |
