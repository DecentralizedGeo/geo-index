---
status: accepted
date_accepted: 2026-11-19
last_updated: 2026-11-19
---

# A record is keyed by chain and attestation UID, and an EAS Scan offchain record takes its endpoint's chain

An attestation UID is not guaranteed to be unique across chains, so a record is identified by its chain and its attestation UID together. A schema is identified by its UID alone. A schema UID is a hash of the schema's three inputs, so it is the same on every chain. An offchain attestation found on EAS Scan is stored under the chain of the EAS Scan endpoint it came from (decided by the user on Claude's recommendation). That way the revocation sweep and a refetch always find it, and its key never changes. If its signed package names a different chain, the record keeps the endpoint's chain and gets the issue `chain_mismatch`.

## Considered options

- **The attestation UID alone.** It can collide across chains.
- **The chain named in the signed package, for offchain records from EAS Scan.** The record would be keyed somewhere other than where the sweep and the refetch look for it. All 26 real packages name their endpoint's chain anyway.

## Consequences

- The OGC feature id is `{chainId}:{uid}`. The single-record route takes the chain as an optional filter, and returns an error listing the chains when a UID exists on more than one and no chain is given.
- An offchain attestation submitted directly (v2) has no endpoint, so it takes the chain its signed package names.
