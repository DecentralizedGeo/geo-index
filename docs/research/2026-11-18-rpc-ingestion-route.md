# Reading attestations straight from the chain: research note

**Date:** 2026-11-18
**Status:** an idea recorded for later. It is not a requirement and is not part of v1 or v2 of the [design](../design/2026-11-17-location-index-api-design.md).
**Scripts and output:** [rpc-route/](rpc-route/)

## Why this came up

v1 of the index ingests only from EAS Scan. EAS has no shared GraphQL service: each chain's EAS Scan site serves its own at `/graphql`, so a chain with no EAS Scan site has nothing for v1 to query.

The chain review for open decision O6 found chains where the EAS contracts are deployed but no EAS Scan endpoint could be found: Arbitrum Sepolia, Unichain, Blast and Celo Sepolia. The user asked whether an onchain attestation could be decoded from its transaction instead, and so imported without EAS Scan.

## Answer

Yes. An onchain attestation can be recovered in full from the chain with read-only RPC calls. EAS Scan is a convenience that has already done this for every attestation on the chains it covers.

Both forms work:

- **Import one attestation** from a transaction hash or a UID.
- **Sync a whole schema** on a chain, by asking an RPC node for the schema's attestation events.

## How it works

### From a transaction hash

1. **Get the transaction receipt** (`eth_getTransactionReceipt`). When EAS records an attestation it emits an `Attested` event, and the receipt holds it:

   ```solidity
   event Attested(address indexed recipient, address indexed attester, bytes32 uid, bytes32 indexed schemaUID);
   ```

   The event gives the attestation UID, schema UID, attester and recipient. It does not carry the attested data. One transaction can hold several of these events.

2. **Ask the EAS contract for the attestation** (`eth_call` to `getAttestation(bytes32 uid)`). It returns the whole record: `uid`, `schema`, `time`, `expirationTime`, `revocationTime`, `refUID`, `recipient`, `attester`, `revocable` and `data`.

3. **Ask the schema registry for the schema string** (`eth_call` to `getSchema(bytes32 uid)`). It returns the schema string, resolver and revocable flag.

The `data` and the schema string are the same two inputs the engine's `process` command takes from an EAS Scan row, so nothing in the engine changes.

With a UID instead of a transaction hash, step 1 is skipped.

### Do not decode the transaction input

The attested data is also in the transaction's call data, but only in a predictable shape when the sender called EAS directly. A transaction sent through another contract, a batch call, a delegated attestation or a smart wallet has a different input. `getAttestation` returns the same record however the attestation was made.

### Discovery: finding every attestation on a schema

The schema UID is an indexed field of the `Attested` event, so `eth_getLogs` can filter on it: the EAS contract's address, the event's topic, and the schema UID as the third indexed topic. Each matching log gives a UID, and `getAttestation` gives the rest.

Public RPC nodes limit how many blocks one `eth_getLogs` request may span, so a sync walks the chain in windows and keeps a block cursor per chain and schema.

## What was measured

All calls were read-only, made on 2026-11-18 with ethers 6.17.0 borrowed from the user's geo-notary checkout.

### One known attestation on Arbitrum One

[rpc-route.mjs](rpc-route/rpc-route.mjs), output in [rpc-route.out](rpc-route/rpc-route.out). The attestation is `0xb815750f…` on the legacy schema `0xba4171c9…`. Its transaction hash came from EAS Scan, and everything after that from `https://arb1.arbitrum.io/rpc`.

| Check | Result |
|---|---|
| `Attested` events in the receipt | 1 |
| UID and schema UID in the event match EAS Scan | yes |
| `getAttestation` data is byte-for-byte what EAS Scan holds | yes |
| Attester and time match EAS Scan | yes |
| `getSchema` returns the schema string | yes |
| `eth_getLogs` filtered by schema UID over a 10,000-block window finds it | yes, 1 event |

### A whole-chain scan of Arbitrum Sepolia, which has no EAS Scan endpoint

[rpc-scan.mjs](rpc-route/rpc-scan.mjs), output in [rpc-scan.out](rpc-route/rpc-scan.out). Node: `https://sepolia-rollup.arbitrum.io/rpc`.

- The 0.2 schema `0xde87be8a…` is registered there.
- Scanning the whole chain (about 330.5 million blocks) for the 0.2 schema and the legacy schema took 68 `eth_getLogs` requests and between 11 and 22 seconds.
- It found **7 attestations**, all on the 0.2 schema, made between 2026-10-16 and 2026-10-20. None on the legacy schema.
- The first five were fetched with `getAttestation` and their first four fields decoded: `lp_version` `1.0.0`, `srs` `urn:ogc:def:crs:EPSG::4326`, location type `geojson` (four) or `geojson-point` (one), and a GeoJSON point. They look like ProofMode records.

These seven records exist today and cannot reach the index through v1.

### Limits met on public RPC nodes

- `sepolia-rollup.arbitrum.io` refuses an `eth_getLogs` request spanning more than 10,000,000 blocks. The error states the limit.
- `arbitrum-one-rpc.publicnode.com` refused the receipt of a 2024 transaction: "Archive requests require a personal token". The chain's own endpoint served it.

Limits differ by provider and by chain, and were measured on these two only.

## What an RPC route would add to the index

Not designed. This is what it would have to cover, for whoever picks it up:

- **An RPC URL per chain** in the chain configuration, and a decision on which providers to depend on. The index would become dependent on RPC providers' limits and uptime as it is on EAS Scan's today.
- **A block cursor** per chain and schema, alongside the existing sync cursors, and a window size per provider.
- **A new `source` value.** The design has `eas_scan` and `geo_index`; records read from the chain would need a third.
- **Revocations.** EAS emits a `Revoked` event with the same fields as `Attested`, and `getAttestation` returns `revocationTime`. Either can drive the revocation sweep. Not tested here.
- **Schema discovery.** The schema registry emits a `Registered` event per schema. Its shape differs between EAS versions, and a filter cannot search schema strings, so discovery would read every registered schema and classify it. Not tested here.
- **Block time and reorganisations.** The attestation's `time` comes from the contract, so no block lookup is needed. A sync reading near the chain head would need to stay a safe distance behind it.
- **Contract addresses.** `location_protocol`'s chain table already holds the EAS and schema registry address for each of its 21 chains. Celo Sepolia is not in that table.
- **Offchain attestations are not covered.** They are never on the chain. Only their optional timestamps and revocations are, as separate events.

## The smaller version

Importing a single attestation by UID or transaction hash needs none of the sync machinery: three calls and one engine `process`. It could be an admin route or part of the v2 submit route, for a chain the library knows and a schema that is indexable.
