# RPC semantics for near-real-time EAS `Attested` ingestion

Researched 2026-12-04. Sources are fetched pages unless marked "(search result)". UNCONFIRMED = not verified in a primary source.

## 1. `eth_subscribe("logs")`

- Reorg: geth docs say logs on the old chain "will be resent with the removed property set to true"; logs from the new chain are also emitted, so one tx can appear twice. https://geth.ethereum.org/docs/interacting-with-geth/rpc/pubsub
- Disconnect: "If the connection is closed all subscriptions that are created over this connection are removed." "Notifications are sent for current events and not for past events." No replay (confirmed). Same page: if buffered notifications reach a limit (currently 10k) geth closes the connection.
- Advice (derived): on close, reconnect, resubscribe FIRST, then backfill `eth_getLogs` from `lastProcessedBlock - N` (overlap) to head over HTTP; dedupe by (blockHash, logIndex) / (txHash, logIndex); handle `removed:true` by deleting that log. Subscription gives no cursor, so persist a block cursor yourself. Third-party guidance agrees (ethers WS provider does not auto-reconnect; backfill over HTTP): https://swiftnodes.io/blog/websocket-reconnect-without-losing-events (search result, secondary).
- `eth_subscribe` itself is not in the base execution-apis spec (WS-only, client-defined; geth is the reference). Provider support of `removed` semantics: UNCONFIRMED per provider.

## 2. Block tags per chain

Tags: `latest`=unsafe/soft head, `safe`, `finalized`. All times are typical, not guaranteed.

| Chain | `safe`? | `finalized`? | Typical latest -> safe / finalized | Reorg risk on `latest` |
|---|---|---|---|---|
| Ethereum L1 | yes | yes | safe ~1 epoch (~6.4 min, justified); finalized ~13-19 min (2-3 epochs) (OP docs cite 13-19 min for L1 finality) | Shallow (1-few blocks) occasionally |
| Optimism / Base / Ink / Soneium / Unichain (OP Stack) | yes | yes | `latest` ~2s block (Base 200 ms flashblocks); safe "a few minutes" (batch posted to L1); finalized ~15-30 min. Batch cadence is chain config; some chains wait hours. Per-chain numbers for Ink/Soneium/Unichain UNCONFIRMED | Sequencer can reorg unsafe blocks until data on L1 (minutes). Practically ~0 in normal operation |
| Arbitrum One / Nova | yes | yes | latest sub-second (soft); finalized = batch posted + Ethereum finality, ~13 min + batch delay. Safe = parent `safe` | Sequencer promise; reversible only if sequencer fails/misbehaves |
| Polygon PoS | `finalized` documented; `safe` UNCONFIRMED (providers list it, no Polygon definition found) | yes, via milestones | finalized ~2-5 s post Heimdall v2 (Polygon docs); checkpoints to L1 are separate and slower | Historically deep (pre-milestones, minutes). Rio (Oct 2025) claimed to end reorgs (Polygon claim; no independent stats found). Treat `latest` as risky; use `finalized` |
| Linea | NO (MetaMask/Infura ref: "safe isn't supported") | yes (hard finality) | soft ~1-2 s; hard finality median <1h40 as of Dec 2025, target ~30 min (Linea docs) | Sequencer; ~0 normally |
| Scroll | UNCONFIRMED | UNCONFIRMED (a provider lists `finalized` for some methods; no Scroll semantics found) | UNCONFIRMED. Docs: max reorg depth 17 blocks since DarwinV2; finality = proof on L1 | up to 17 blocks per Scroll docs |
| Celo (OP Stack L2) | yes (OP Stack) | yes | Celo sets op-node `--sequencer.use-finalized`: L2 derives only from finalized L1 blocks, so safe is reorg-resistant; finalized ~ L1 finality (~15-30 min). Celo tag mapping not stated in Celo docs; inferred | Sequencer only |
| Telos EVM | UNCONFIRMED | UNCONFIRMED | UNCONFIRMED; test live endpoint (compare `finalized` vs `latest` over time) | UNCONFIRMED |

Sources:
- OP Stack: https://docs.optimism.io/stack/transactions/transaction-finality
- Arbitrum: https://docs.arbitrum.io/how-arbitrum-works/reference/finality-and-reorgs (indexers should credit only at `finalized`; Nitro reads parent chain's tags) and https://docs.arbitrum.io/for-devs/troubleshooting-building
- Polygon: https://docs.polygon.technology/pos/concepts/finality/finality/ ; Rio: https://polygon.technology/blog/polygon-launches-major-payments-upgrade-with-rio-faster-lighter-and-easier-to-build (search result); Sept 2025 milestone delay bug 10-15 min: https://www.theblock.co/news/ecosystems/2025-09-10-polygon-hard-fork-address-finality-bug-transaction-delays-370249 (search result)
- Linea: https://docs.linea.build/network/overview/transaction-finality , https://docs.linea.build/network/how-to/finalized-block (search result; `eth_call` doesn't support finalized)
- Scroll: https://docs.scroll.io/en/developers/ethereum-and-scroll-differences/
- Celo: https://docs.celo.org/cel2/whats-changed , https://specs.celo.org/finality.html (search result)
- Provider note (search result): QuickNode says safe/finalized only on Ethereum, Gnosis, Arbitrum, Nova, Avalanche (likely outdated; provider-specific).
- Ethereum L1 tag definition: the execution-apis spec (https://ethereum.github.io/execution-apis/) was not fetched directly; UNCONFIRMED from primary spec. `eth_getLogs` accepting `safe`/`finalized` in fromBlock/toBlock is shown in provider docs (MetaMask/Sei page).

Design implication: do not assume `safe` exists. Per-chain config `confirmationTag: 'finalized' | 'safe' | depth N`, with fallback to `latest - N` blocks when the tag errors. Linea has no `safe`.

## 3. `eth_newFilter` / `eth_getFilterChanges`

- Filter state is per node, not on-chain. Geth expires idle filters after ~5 min (only getFilterChanges resets it). Restart or load-balancer hop gives `-32000 filter not found`; missed logs are not recovered by repolling; recreate the filter and backfill with `eth_getLogs`. Sources (search result, secondary): https://docs.chainstack.com/docs/understanding-ethereums-filter-not-found-error-and-how-to-fix-it , https://www.dwellir.com/blog/eth-newfilter-getfilterchanges-production , https://support.quicknode.com/articles/3189616412-error-code-32000-message-filter-not-found
- Conclusion (confirmed by secondary sources): unreliable on load-balanced public RPCs; avoid. Prefer getLogs with own cursor.

## 4. `eth_getLogs` range limits (verify live; limits change)

| Provider | Limit |
|---|---|
| Alchemy Free | 10 blocks per query, all listed chains; responses capped 150 MB (https://www.alchemy.com/docs/reference/eth-getlogs). Not 500. |
| Alchemy PAYG | <=10,000 blocks any log count, or any range with <=10,000 logs (search result, support.alchemy.com) |
| QuickNode | 5 blocks free trial; 10,000 paid (https://support.quicknode.com/hc/en-us/articles/10258449939473) |
| Infura | ~10,000 logs cap (-32005) per issue report; block-range figure UNCONFIRMED |
| Chainstack | -32602 on too-wide ranges per plan |
| publicnode, Ankr, chain official RPCs (mainnet.base.org, etc.) | UNCONFIRMED; no documented maximum found. Probe at runtime |

Design implication: make chunk size adaptive per endpoint (halve on range/limit errors, as viem does), default conservative (e.g. 10 blocks for free Alchemy, 1000-2000 otherwise), and prefer filtering by EAS contract `address` + `topics[0]` to keep result counts small.

## 5. Client library patterns

viem `watchEvent` (https://viem.sh/docs/actions/public/watchEvent):
- `poll` defaults false on WebSocket transport, true otherwise; `poll:false` uses `eth_subscribe` logs.
- Polling mode: `eth_newFilter` + `eth_getFilterChanges` each `pollingInterval`; if the provider lacks filters, falls back to `eth_getLogs` per block range; on getLogs failure retries smaller ranges.
- Docs do NOT describe `removed` handling or backfill beyond `fromBlock`. Hence viem alone does not guarantee no-gap or reorg correctness; own cursor required. (`watchContractEvent` is the same mechanism scoped to an ABI; not fetched separately.)
- viem `webSocket` transport has reconnect options; whether it replays missed logs: UNCONFIRMED (assume no).

ethers v6: `WebSocketProvider` does not auto-reconnect (secondary sources); JsonRpcProvider polling default 4000 ms, `pollingInterval` handling had bugs fixed in 6.12.1 (search result: https://docs.ethers.org/v6/api/providers/ , ethers issues 4703/4644). Do not rely on `provider.on(filter)` for gapless delivery.

## Recommended pattern (summary)

Cursor-based `eth_getLogs` polling over HTTP as the source of truth: persist `lastBlock`; each tick query `[cursor - overlap, head]` where head = `finalized` (or `safe`, or `latest - N`) per chain; chunk adaptively; dedupe on (blockHash, logIndex). Optionally add WS `eth_subscribe` purely as a low-latency hint (trigger an immediate poll) or for unconfirmed "preview" events; on WS drop, resubscribe then backfill. Latency vs safety trade-off: reading at `latest` gives seconds but needs reorg handling (delete on `removed`/hash mismatch); `finalized` costs ~minutes on Polygon/Ethereum-secured L2s up to 15-30+ min (Linea up to ~1.5h).
