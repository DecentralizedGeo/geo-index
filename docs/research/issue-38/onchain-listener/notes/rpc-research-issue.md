# Research issue material: an RPC log source (the human's side quest)

Not ready-for-agent. This is the source for a separate research issue linked from the faster-sync issue. Round 1's full reasoning is in [../rounds/round-1.md](../rounds/round-1.md) §2.3 and §3 items 2–3. The provider and finality facts are in [providers.md](providers.md) and [rpc-semantics.md](rpc-semantics.md). Review fixes are in [adversarial-review-r1.md](adversarial-review-r1.md).

## Why it might be wanted
- Latency under a minute: EAS Scan adds its own 60 s poll, and it has no reorg handling.
- Chains with no EAS Scan endpoint: Unichain, Blast and Arbitrum Sepolia, with 7 known attestations on Arbitrum Sepolia.
- New schemas found in seconds through `Registered` events, not on the next discovery run.

## Design sketch (from round 1, after review)
- **Config:** each chain gets `rpc_url`, `start_block` (the EAS deployment block) and `confirmations` in `config/chains.json`, with an optional keyed URL from an env secret.
- **Cursors:** one block cursor per (chain, schema).
  - Schemas whose cursor is at the chain's head share one `eth_getLogs`: EAS address, topic0 ∈ {Attested, Revoked}, topic3 ∈ those schemas.
  - A schema that joins later starts at `start_block` and catches up alone, in windows sized to what the provider allows.
- **Revocations:** `Revoked` logs are filtered on all stored schemas, indexable or not (ADR 0004).
- **Fetching:** `getAttestation(uid)` is called at the log's block hash. An empty result is retried, and the cursor does not advance past it.
- **Job:** one `listen` job under one advisory lock, ticking about every 15 s, with chains polled concurrently inside it. A lock per chain would exhaust the pg pool's default of 10 clients.
- **Discovery:** `Registered` logs are read in the same poll, with `getSchema` on EAS 0.26 chains. On RPC-only chains the first run reads them from `start_block`.
- **Confirmation depths:**

  | Chains | Read up to |
  |---|---|
  | OP Stack, Arbitrum | `latest − 2` |
  | Polygon | `finalized` |
  | Ethereum and testnets | `latest − 3` |
  | Linea, Scroll | `latest − 20` |
  | Telos | `finalized` if supported, else `latest − 20` |

- **EAS Scan sync stays** as the backstop. It is also the only path for the offchain attestations EAS Scan holds.
- **Vocabulary:** new `source` value `chain`, and new `origin` value `chain`. The glossary entries Sync, Discovery and Revoked would change, and so would Synced chain, which design O6 stands on (the human kept O6 for now).

## Options considered (summary)
- **EAS Scan polling:** latency about 1–3 min, and no RPC dependency.
- **`eth_getLogs` polling:** recommended for this quest.
- **`eth_subscribe`:** no replay after a disconnect, so useful only as a wake-up hint.
- **Webhooks** (Alchemy, QuickNode, Moralis, Goldsky): none covers Telos, they cost between 5 free webhooks and $249/mo, and we would still need our own poll.
- **The Graph:** gaps in chain coverage, and no official EAS subgraph.
- **Ponder, rindexer, Envio:** a second process writing to the database.

## Ingestion seam (for reference; owned by `offchain-onboarding` from round 2)
- **Signature:** `ingest(client, info, items: SourceItem[], source)`, where `SourceItem` is the source item of design §6.
- **Behaviour:** it runs the engine's `process` on the items and stores one record per item (ADR 0003/0005). It returns per-item results: inserted or already present, flags and issues.
- **Transactions:** it runs on the caller's transaction client, and the caller writes its own cursor in the same transaction.

## Open questions to settle in the research
- **Product:**
  - Is a dependency on an RPC provider acceptable: public endpoints by default, or a paid key at roughly $0–50/mo?
  - Who needs the freshness (dashboard ETL, MCP, third parties)?
  - Do testnets count toward the latency target?
  - Is outbound push wanted?
  - Should a reorged-out record be kept or flagged?
  - Should "synced chain" (O6) be revisited?
  - Can RPC-only chains refill after a database reset?
- **Technical:**
  - What are the real public RPC rate and range limits per chain at a 15 s poll, and does a full-history `getLogs` from `start_block` work?
  - What do `safe` and `finalized` mean on Telos and on Scroll?
  - How does the engine's spawn-per-batch behave under a burst?

## Measurement spike (first task of the research issue)
- Run a throwaway poll loop for 24 h on all 21 chains' public RPCs, with no writes to the index.
- Record, per chain: errors and rate limits hit, the largest `getLogs` range accepted, the latency from `latest` to `safe` and to `finalized`, and the logs seen against EAS Scan's count for the same window.
- Base it on `docs/research/rpc-route/rpc-scan.mjs`.
