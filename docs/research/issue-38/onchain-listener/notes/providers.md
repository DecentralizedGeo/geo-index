# Provider comparison: near-real-time EAS Attested/Revoked ingestion

Read 2026-12-04. Primary sources: providers' own docs/pricing pages (URLs per section). Anything not confirmed from a primary source is marked UNCONFIRMED. Some pages were read through a summarising fetcher; where a summary contradicted raw docs, the raw docs won (noted).

Target: filter = EAS contract address + Attested/Revoked topic0 (+ topic3 = schemaUID for Attested) on 12 mainnets + 6 testnets (+ Unichain, Blast, Arbitrum Sepolia, not synced today).

## 1. Summary table

Chain key: Y = confirmed in provider docs, N = confirmed absent, ? = UNCONFIRMED.
Columns are Telos / Soneium / Ink / Arb Nova / Celo / Linea / Scroll / Scroll Sepolia / Ink Sepolia / Unichain / Blast / Arb Sepolia.

| # | Option | Delivery | Filter addr+topic0+topic3 | Reorg | Guarantees / auth | Chain coverage (T/So/Ink/Nova/Celo/Lin/Scr/ScrSep/InkSep/Uni/Bl/ArbSep) | Free tier | Cheapest paid | Lock-in / ops |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Alchemy Custom Webhooks | push webhook | Y: GraphQL `logs(filter:{addresses, topics})`, topics order-dependent, OR-lists; so topic3 needs topic1/2 as null/wildcards (UNCONFIRMED how wildcard is spelled) | no reorg/removed doc found (UNCONFIRMED) | in-order first delivery; retries w/ exp. backoff up to 10 min (free/PAYG); HMAC-SHA256 signing key per webhook | per-chain webhook; RPC list: T N, So Y, Ink Y, Nova N (deprecated), Celo Y, Lin Y, Scr Y, ScrSep not seen, InkSep Y, Uni Y, Bl not seen, ArbSep Y. Webhook-per-chain support UNCONFIRMED (dashboard Chains page is JS) | 30M CU/mo, 5 webhooks, 5 apps | PAYG ~$0.50/M CU (pricing page) or $0.525/M (plans doc), 100 webhooks | low; one webhook per chain (18 needed, free cap 5, PAYG cap 100) |
| 2a | QuickNode Streams | push webhook (also S3, Postgres, Kafka, Azure) | Y: server-side JS/Go filter on logs dataset, arbitrary | Y: parent-hash detection, "restream on reorg" (`fix_block_reorgs:1`), payload `reorgs`/`blocks_reorged`; NOT on Free trial | sequential, waits for 2xx, retries then pauses (default 3 retries); "exactly-once in finality order" claim; HMAC security token + optional mTLS; backfill from block | T N, So Y, Ink Y, Nova Y, Celo Y, Lin Y, Scr Y, ScrSep N, InkSep Y, Uni Y, Bl N, ArbSep Y. Also Sepolia, OP Sep, Base Sep, Amoy Y | 10M credits, 1 stream, 1 month trial, no reorg | Build $49/mo (80M credits, 10 streams); 18+ chains needs Accelerate $249/mo (100 streams) | billed per BLOCK not per match: filters do not reduce credits; L2s with fast blocks expensive |
| 2b | QuickNode Webhooks | push webhook | partial: templates ("contract events", wallet transfers); custom filter only via Streams per docs; topic3 filter UNCONFIRMED | "automatic reorg handling" (no detail) | retries on non-200, gzip | UNCONFIRMED (page JS-rendered) | 1 active webhook | Build $49 (10 webhooks), Accelerate $249 (20) | 30 credits per delivered payload |
| 3 | Goldsky (Turbo/Mirror pipelines, subgraphs) | webhook sink (at-least-once) or Postgres sink; subgraph webhooks | pipelines on raw logs, filter by SQL/transform (UNCONFIRMED exact); subgraph = own mapping | pipelines: block-hash continuity, corrections flow as records; webhook sink is append-only, consumer applies corrections | at-least-once; retries forever on 408/429/5xx, other 4xx fails pipeline; static header secret (not HMAC) | subgraphs: T mainnet listed but contradictory (UNCONFIRMED), So Y, Ink Y, Nova Y (mainnet), Celo Y (mainnet), Lin Y, Scr Y, ScrSep N, InkSep Y, Uni Y, Bl Y, ArbSep Y; Mirror/Turbo chain list UNCONFIRMED | Starter: 3 subgraphs, 100k entities, 1 pipeline, $100 one-time credit then paused | Scale: subgraph worker $0.065/h (~$47/mo each), pipeline $0.115/h (~$84/mo) | higher; own pipeline DSL; no public EAS subgraph found on Goldsky |
| 4 | The Graph (Studio/network), Substreams | pull (GraphQL poll); Substreams stream; no webhooks | subgraph handlers indexed by schema field; poll `attestations(where:{schema})` | handled by indexer; reorg-safe | n/a | registry (2026-12-03): subgraph indexers T N, So subgraph listed but no rewards, Ink N (substreams only), Nova N, Celo Y, Lin Y, Scr Y, ScrSep Y(no rewards), InkSep N, Uni Y, Bl N, ArbSep Y | Studio: 100k queries/mo free | $2 per 100k queries | polling latency; deploy/curate burden |
| 5 | Moralis Streams | push webhook | contract events via ABI + advanced filters; topic3 UNCONFIRMED | `confirmed:false` then `confirmed:true`; drop of unconfirmed not signalled in docs read | retries (count in payload), manual replay, `x-signature` (keccak of body+API key) | N for Telos, Soneium, Ink, Nova, Celo, Scroll, Unichain, Blast, ScrSep, InkSep. Y: Eth, OP, Polygon, Base, Arb, Linea, Amoy, Base Sep, Sepolia, OP Sep, Arb Sep | no self-serve free plan (trial on request) | API Starter $149/mo (2M CU); Streams not yet in $10 Data Feeds | fails coverage |
| 6a | Ponder (self-host) | pull over your RPC, optional ws | Y: address + indexed arg filters (`filter.args`) | Y: `reorgWindow` default 180 s | you own it; no webhooks (you query in-process) | any EVM RPC | OSS free | RPC cost | Node+Postgres, matches stack |
| 6b | Envio HyperIndex/HyperSync | indexer; HyperSync API | Y | Y (per-chain rollback v3.10) | HyperSync API token needed | HyperSync: T N, So Y, Ink Y, Nova Y, Celo Y, Lin Y, Scr Y, ScrSep N, InkSep N, Uni Y, Bl Y, ArbSep Y, Sepolia, OP Sep, Base Sep, Amoy Y. (Their text line claims Telos/ScrSep/InkSep; table does not: UNCONFIRMED) | HyperSync free, fair-use rate limit; HyperIndex dev plan free | paid from $70/mo | token dependency |
| 6c | rindexer (self-host) | RPC polling/ws; streams (webhook/Kafka/etc) | Y (events from ABI, filters UNCONFIRMED for topic3) | Y: ReorgCoordinator (v0.41 beta), `reorg_safe_distance`, `__rindexer_reorg` stream notification (secondary source) | you own it | any EVM RPC | MIT | RPC cost | Rust binary, young project |
| 7 | Public RPC polling / wss | pull / wss | native eth_getLogs address+topics | `removed:true` over wss; polling with confirmations depth | none, you own retries | see section 7 | public: rate limited | n/a | cheapest, most ops |

## 2. Per-provider notes

### 1. Alchemy
- Webhook types and chain pointer: https://www.alchemy.com/docs/reference/webhooks-overview.md (supported chains are only on dashboard.alchemy.com/chains; not machine-readable, so webhook-per-chain support UNCONFIRMED).
- Filters: https://www.alchemy.com/docs/reference/custom-webhook-filters.md : `BlockLogsFilterCriteria` has `addresses` and `topics` (`[[Bytes32!]!]`, order-dependent, "up to 4 topics allowed per address", OR within a position). Empty topics = all events (warning on cost).
- Delivery behavior (from https://www.alchemy.com/docs/llms-full.txt, "Webhook Delivery Behavior"): first-time deliveries in order; automatic exponential-backoff retries for non-200, up to 10 min (Free/PAYG), 1 h Enterprise; manual retries "coming soon". Signature: HMAC SHA-256 with per-webhook signing key; source IPs published.
- Reorg: no webhook reorg/removed handling found. Only websocket docs state `removed:true` replays (UNCONFIRMED for Custom Webhooks).
- Each Custom Webhook maps to a single chain: 18 chains = 18 webhooks. Free = 5, PAYG = 100 (https://www.alchemy.com/docs/llms-full.txt "Plans overview"). So free tier cannot cover all chains.
- Plans: Free 30M CU/mo, 300 CU/s; PAYG listed at $0.525/M in plans doc, $0.50/M (first 300M) then $0.45 on https://www.alchemy.com/pricing (doc discrepancy). Custom webhook availability on Free: UNCONFIRMED (pricing page silent; 5 webhooks listed on free).
- Webhook cost: bandwidth, 0.04 CU/byte, about 40 CU per ~1 KB event (https://www.alchemy.com/docs/reference/compute-unit-costs). Negligible at this volume.
- Chains (from Alchemy RPC endpoint table in llms-full.txt): Telos not listed; Arbitrum Nova support spun down (deprecation notice in same file); Blast and Scroll Sepolia not found; Soneium, Ink (+Sepolia), Celo, Linea, Scroll, Unichain, Arb Sepolia, Amoy, Base Sepolia, OP Sepolia, Sepolia listed.

### 2. QuickNode
- Streams docs: https://www.quicknode.com/docs/streams.md (60+ chains), supported chains https://www.quicknode.com/docs/streams/supported-chains.md . Verified in raw table: Soneium, Ink, Ink Sepolia, Arbitrum Nova, Celo, Linea, Scroll (mainnet only), Unichain, Arbitrum Sepolia, Base/Base Sepolia, Ethereum/Sepolia, Optimism/OP Sepolia, Polygon/Amoy all present. Telos, Blast, Scroll Sepolia absent. (A summarised fetch wrongly claimed Telos/Blast present; raw table says otherwise.)
- Reorg: https://www.quicknode.com/docs/streams/reorg-handling.md . Reorg detected by parent-hash mismatch; with "Restream on reorg" (`fix_block_reorgs: 1`) affected blocks are re-delivered, payloads carry `reorgs`/`blocks_reorged`; consumer should overwrite when `batch_start_range` is not increasing. Pricing table (https://www.quicknode.com/pricing.md) shows reorg handling NOT on the Free trial, available from Build. `keep_distance_from_tip` trades latency for fewer reorgs.
- Delivery: https://www.quicknode.com/docs/streams/destinations/webhooks.md . Sequential; no next batch until 2xx; defaults timeout 30 s, retry every 1 s, pause stream after 3 failed retries (so a long outage pauses the stream; resume continues from where it stopped, per REST activate doc). HMAC security token, custom headers, optional mTLS. FAQ claims exactly-once in finality order (https://www.quicknode.com/docs/streams/faq.md). Backfill by block range (https://www.quicknode.com/docs/streams/backfilling.md).
- Filters: server-side JS or Go over blocks/receipts/logs; can match address, topic0, topic3 trivially. Filters do not reduce credits (https://www.quicknode.com/docs/streams/billing.md).
- Cost model: credits = blocks processed x per-block multiplier, regardless of matches. Logs dataset: 20 credits/block for Ethereum, Optimism, Base, Arbitrum One/Nova, Ink, Linea, Soneium, Unichain, Polygon, testnets; 30 Scroll; 40 Celo. Ethereum alone = ~4.3M credits/mo (docs example). Arbitrum at ~0.25 s blocks would be ~10M blocks x 20 = ~200M credits/mo for one chain (block time is my estimate, UNCONFIRMED). All 18 chains plausibly exceeds Accelerate's 450M included; not modelled precisely.
- Plans (https://www.quicknode.com/pricing.md): Free trial 10M credits, 1 stream, 1 webhook, 1 month; Build $49/mo (80M credits, 10 streams, 10 webhooks, overage $0.62/M); Accelerate $249/mo (450M, 100 streams, 20 webhooks). One stream per chain, so 18 chains needs Accelerate.
- Webhooks product (https://www.quicknode.com/docs/webhooks.md): 30 credits per delivered payload, templates only (custom filter pushes you to Streams), retries on non-200, "reorg handling" stated without detail. Cheap for low volume, but per-chain webhook limit (Build 10, Accelerate 20) and chain list UNCONFIRMED.

### 3. Goldsky
- Subgraph chains: https://docs.goldsky.com/chains/supported-networks . Listed with subgraphs: Ethereum, Optimism, Polygon(+Amoy), Base, Arbitrum One(+Sepolia), Soneium(+testnet), Ink(+Sepolia), Linea, Unichain, Blast; Arbitrum Nova, Celo, Scroll, Telos shown as mainnet only. Page text is internally contradictory for Scroll (testnet) and Telos (lists testnet ids 41), so those are UNCONFIRMED. Mirror/Turbo chain list: UNCONFIRMED (page has no Mirror column).
- Webhook sink: https://docs.goldsky.com/mirror/sinks/webhook : POST JSON, at-least-once, batches (default 1000 rows / 1 s flush), 2xx ack, retries forever with exponential backoff on network/408/429/5xx, other 4xx fails the pipeline, auth is a static header from `httpauth` secret (no HMAC). Turbo equivalent: https://docs.goldsky.com/turbo-pipelines/sinks/webhook.md . Mirror vs Turbo status UNCONFIRMED (Goldsky pushes migration to Turbo).
- Reorgs: https://docs.goldsky.com/turbo-pipelines/delivery-guarantees : webhook sink append-only, corrections arrive as extra records; Postgres sink applies upserts/deletes (converges to canonical chain). Best fit if using the Goldsky Postgres sink, but then geo-index would need to read their tables; PostGIS in the Coolify box is not a supported sink (UNCONFIRMED; Postgres sink is, but needs reachable host).
- Subgraph webhooks: https://docs.goldsky.com/subgraphs/webhooks : entity INSERT/UPDATE/DELETE, no ordering guarantee, retry count in payload, optional secret; docs recommend pipelines for guaranteed delivery.
- EAS on Goldsky: no Goldsky-hosted public EAS subgraph found in docs or search. The only EAS subgraph found is community `eshaan7/subgraph-eas` on The Graph Studio (Base). You would deploy your own.
- Pricing (https://goldsky.com/pricing): Starter free = 3 subgraphs / 2,250 worker-hours / 100k entities, 1 Turbo pipeline / 750 h / 1M events, $100 one-time credit, then infrastructure paused until Scale. Scale: subgraph $0.065/h (~$47/mo per always-on subgraph), pipeline $0.115/h (~$84/mo). One subgraph per chain, so 18 chains is ~$850/mo on Scale; free covers 3. (Pipeline may cover multiple chains; UNCONFIRMED.)

### 4. The Graph / Substreams
- Network registry JSON https://networks-registry.thegraph.com/TheGraphNetworksRegistry.json (v0.9.2, 2026-12-03). Subgraph services: Telos none; Arbitrum Nova none; Blast none; Ink none (substreams/firehose only); Ink Sepolia none; Soneium and Soneium testnet present but no indexing rewards; Scroll Sepolia present, no rewards; Celo, Linea, Scroll, Unichain, Polygon, Base, OP, Arb, Ethereum and Sepolia-class testnets present. Docs supported-networks page was JS-rendered and incomplete (https://thegraph.com/docs/en/supported-networks/).
- Cost: Studio 100k free queries/mo, then $2 per 100k (https://thegraph.com/studio-pricing/). Billing doc: https://thegraph.com/docs/en/subgraphs/billing/.
- Delivery is pull only (no webhooks). Substreams can stream but needs a consumer plus provider; Substreams-powered subgraph latency not documented in pages read: UNCONFIRMED. Decentralized-network indexing lag after deploy and per-chain query lag UNCONFIRMED. Poor fit for seconds-level latency and for missing chains.

### 5. Moralis Streams
- Chains: https://docs.moralis.com/streams/supported-chains (via fetcher): Ethereum, Optimism, Polygon, Base, Arbitrum, Linea; testnets Amoy, Base Sepolia, Sepolia, OP Sepolia, Arb Sepolia. Not listed: Telos, Soneium, Arb Nova, Celo, Ink, Scroll, Unichain, Blast, Scroll Sepolia, Ink Sepolia.
- Billing: 10 CU per record, only `confirmed:true` charged, a log event counts as a record (https://docs.moralis.com/streams/pricing). No self-serve free plan; trial by request. API Starter $149/mo = 2M CU, Streams "Soon" on $10 Data Feeds plan (https://moralis.com/pricing/).
- Confirmed/unconfirmed duplicates, `x-signature` header, `retries` count, replay available (https://docs.moralis.com/streams/quickstart/receive-your-first-webhook). Reorg signalling for EVM UNCONFIRMED. Fails chain coverage; only useful as a partial add-on.

### 6. Self-hosted indexers
- Ponder (https://ponder.sh/docs/api-reference/ponder/config): per-chain `rpc` (string or viem fallback), optional `ws`, `pollingInterval` default 1000 ms, `reorgWindow` default 180 s (max 600), `ethGetLogsBlockRange`; `filter: {event, args}` matches indexed args (topic3 = schema UID is an indexed `schema` arg in `Attested`). Docs warn most apps need a paid RPC. Runs as Node plus Postgres; matches our container shape. But 18 chains polling at 1 s default must be tuned (pollingInterval 12-15 s) to fit RPC limits.
- Envio HyperIndex/HyperSync: HyperSync endpoints from https://docs.envio.dev/docs/HyperSync/hypersync-supported-networks (raw table): Soneium, Ink, Arbitrum Nova, Celo, Linea, Scroll, Unichain, Blast, Polygon Amoy, Base Sepolia, Sepolia, OP Sepolia, Arbitrum Sepolia present; Telos, Scroll Sepolia, Ink Sepolia not in the table (the page's summary line claims Telos/Scroll Sepolia/Ink Sepolia: contradictory, UNCONFIRMED). Pricing https://envio.dev/pricing: HyperSync free package with fair-use rate limit, no card; paid from $70/mo. HyperIndex reorg handling documented (https://docs.envio.dev/docs/HyperIndex/overview). Self-host needs `ENVIO_API_TOKEN`. RPC-only chains supported without token. Note HyperSync data is polled; end-to-end latency in seconds UNCONFIRMED.
- rindexer (https://github.com/joshstevens19/rindexer): Rust, MIT, any EVM chain via RPC, optional HyperSync for backfill, Postgres/ClickHouse/CSV storage, streams (webhook/Kafka/RabbitMQ/Redis). Reorg: `reorg_safe_distance` and a ReorgCoordinator emitting `__rindexer_reorg` to streams (from https://deepwiki.com/joshstevens19/rindexer/9.4-reorg-safety and rindexer.xyz/llms-full.txt, secondary; verify against official docs before relying). topic3 filtering UNCONFIRMED.

### 7. Public / free RPC for polling and wss

**Alchemy CU costs** (https://www.alchemy.com/docs/reference/compute-unit-costs): eth_getLogs 60 CU, eth_blockNumber 10 CU, eth_subscribe 10 CU; free tier 30M CU/mo (300 CU/s); wss connections capped at 100 on Free.

CU math, 30-day month, 18 chains:
- 15 s interval = 172,800 polls/chain/mo, 3,110,400 polls across 18 chains.
- 2 calls/poll (blockNumber + getLogs = 70 CU): 217.7M CU/mo = 7.3x the 30M free allowance. At about $0.50/M that is about $109/mo.
- getLogs only (60 CU, track last block yourself): 186.6M CU/mo.
- 12 s interval, 2 calls: 272M CU/mo.
- 60 s interval, 2 calls: 54.4M CU/mo (still over free).
- Free tier alone covers 30M / 70 = ~428k polls = ~2.5 chains at 15 s.
- Alchemy only covers part of the list (no Telos, Nova deprecated, Blast / Scroll Sepolia not found), so it cannot be the sole source anyway.
- eth_subscribe logs over wss is billed by bandwidth (0.04 CU/B); at this volume cost is near zero, but wss gives `removed:true` reorg replays (https://www.alchemy.com/docs/llms-full.txt). Reconnect/missed-event gaps need a getLogs catch-up.

**Infura**: free tier 3M credits/day with 500 credits/s per a search result of docs.infura.io pricing (one older page said 6M; UNCONFIRMED). eth_getLogs 255 and eth_blockNumber 80 credits per Chainstack comparison page, not found on Infura's own table (UNCONFIRMED). Chain coverage for Telos, Soneium, Ink, Nova, Celo, Linea, Scroll, Unichain, Blast: UNCONFIRMED (docs.metamask.com pages 404 for fetcher).

**dRPC** (https://drpc.org/pricing): free = 50M CU/mo, ~2.5M requests, 25 RPS; Pro from $49/mo. Per-method CU and free-tier getLogs block range: UNCONFIRMED. Has HTTP+wss for every chain below (per chainlist).

**Public RPCs** (chainlist data https://chainlist.org/rpcs.json read 2026-12-04; presence only, rate limits and eth_getLogs range caps UNCONFIRMED, public endpoints commonly cap block range and rate):

| Chain | HTTP candidates | WSS candidates |
|---|---|---|
| Ethereum | publicnode, drpc | wss://ethereum-rpc.publicnode.com, wss://eth.drpc.org |
| Optimism | https://mainnet.optimism.io, publicnode | wss://optimism-rpc.publicnode.com |
| Telos | https://rpc.telos.net, telos.drpc.org, ankr | wss://telos.drpc.org only |
| Polygon | rpc.ankr.com/polygon | wss://polygon-bor-rpc.publicnode.com |
| Soneium | https://rpc.soneium.org, drpc | wss://soneium.drpc.org only |
| Base | https://mainnet.base.org | wss://base-rpc.publicnode.com |
| Arbitrum One | https://arb1.arbitrum.io/rpc | wss://arbitrum-one-rpc.publicnode.com |
| Arbitrum Nova | https://nova.arbitrum.io/rpc, publicnode | wss://arbitrum-nova-rpc.publicnode.com |
| Celo | https://forno.celo.org | wss://forno.celo.org/ws |
| Ink | https://rpc-gel.inkonchain.com, drpc | wss://rpc-gel.inkonchain.com |
| Linea | https://rpc.linea.build | wss://rpc.linea.build, publicnode |
| Scroll | https://rpc.scroll.io | wss://scroll-rpc.publicnode.com |
| Unichain | https://mainnet.unichain.org, publicnode | wss://unichain-rpc.publicnode.com |
| Blast | publicnode, drpc | wss://blast-rpc.publicnode.com |
| Polygon Amoy | rpc-amoy.polygon.technology, publicnode | wss://polygon-bor-amoy-rpc.publicnode.com |
| Base Sepolia | drpc, tenderly | wss://base-sepolia-rpc.publicnode.com |
| Scroll Sepolia | https://sepolia-rpc.scroll.io | wss://scroll-sepolia-rpc.publicnode.com |
| Ink Sepolia | https://rpc-gel-sepolia.inkonchain.com | wss://ink-sepolia-rpc.publicnode.com |
| Sepolia | publicnode, tenderly | wss://ethereum-sepolia-rpc.publicnode.com |
| OP Sepolia | https://sepolia.optimism.io | wss://optimism-sepolia.drpc.org only |
| Arbitrum Sepolia | drpc, tenderly | wss://arbitrum-sepolia-rpc.publicnode.com |

Every chain on the list has at least one public HTTP RPC, and every chain has at least one public wss in chainlist, including Telos (drpc only). Free publicnode on Telos is not listed.

## 3. Recommendation sketch (for the issue, not a decision)
- Only self-run listeners (own RPC poll, Ponder, rindexer) and QuickNode Streams cover Telos-excluded set; nobody except public RPCs / dRPC / Ankr covers Telos at all.
- A push provider alone cannot cover all chains: QuickNode lacks Telos, Blast, Scroll Sepolia; Alchemy lacks Telos, Nova, probably Blast/Scroll Sepolia; Moralis lacks 10 chains.
- Practical fit at this volume: poll `eth_getLogs` (address + topic0, optionally topic3 list) per chain every 15-30 s against public/dRPC endpoints with a confirmations depth, using a push provider (Alchemy webhook on a few big chains) only to cut latency. Needs a reorg-safe cursor (confirmations or `removed` handling).
