# Audit: design doc and data-model diagrams against the v1 code

Audited 2026-12-04 at `a57426e` (main). Read-only. Sources:

- Design: `docs/design/2026-11-17-location-index-api-design.md` (783 lines). Cited below as `D:<line>`.
- Diagrams: `docs/diagrams/data-model.md` (619 lines). Cited as `DM:<line>`.
- Code: `src/`, `migrations/`, `packages/index-engine/lib/src/`, `config/`, `test/`, `mise.toml`, `Dockerfile`.

**Headline.** The design was already patched for ADR 0011 (header `D:8`, `D:315-323`, `D:586`, `D:736`), so event time is mostly current. What is stale is the data model (`D:368-394`), ingestion details (`D:408`, `D:423-437`), the engine protocol field names (`D:224-227`), job cadence (`D:542`) and env vars (`D:501`, the only one named). `data-model.md` is accurate on substance, and its "Open questions" list is still true item by item. Its one stale line is the branch name (`DM:5`).

---

## 1. Stale or contradicted claims in the design doc

### 1.1 Routes and paths

Every route the design names for v1 exists. Actual registrations are in `src/app.ts`: `/health` :87, `/openapi.json` :81, `/v1/chain/list` :95, `/v1/issue/list`, `/v1/stats` :183, `/v1/schema/list`, `/v1/schema/:uid` :291, `/v1/record/list` :314, `/v1/record/:uid` :325, `/` :375, `/conformance` :384, `/collections` :401, `/collections/:collectionId` :409, `.../items` :424, `.../items/:featureId` :449, `POST /admin/schema/discover` :493, `/admin/sync` :497, `/admin/reprocess` :517.

| Design | What the code does |
|---|---|
| `D:495` "each only starts a job" | Each admin route **awaits the whole run**, then answers 204. It answers 409 `run_in_progress` if the advisory lock is held (`src/app.ts:493-520`, `src/jobs.ts:91`). The HTTP call blocks for the full run. |
| `D:460` "An OpenAPI document is generated … and served" | True: it is served at `/openapi.json` (`src/app.ts:81`), as OpenAPI 3.0.3 (:66). The design never names the path. There is no Swagger UI, which is the `api-swagger` scope. |
| `D:470` `limit` maximum 1000 | REST refuses more than 1000 (`src/app.ts:740`). The OGC items route clamps to 1000 (`src/app.ts:437`, :764). The design does not say they differ. |
| `D:473` `geometry_type=polygon` | Also matches `MULTIPOLYGON`, for H3 cells across the antimeridian (`src/record-list.ts:29`). Not in the design. |
| `D:545` "`bbox` at the antimeridian" left to the builder | Decided: a box whose west edge lies east of its east edge is split in two (`src/record-list.ts:179-180`). |
| `D:485` schema list/detail shows "schema string, problems, record count, chains" | True. But `origin` is a filter (`src/app.ts:279-286`) and is **not returned**. `resolver`, `revocable` and `first_seen_at` are not returned either (`schemaColumns`, `src/app.ts:589-591`). |
| `D:526` "the OGC API Features conformance suite" | Not run. There is no teamengine or ETS. Only the hand-written `test/service/ogc-features.test.ts`. |
| `D:524` Web Mercator and UTM cross-check against PostGIS `ST_Transform` | Exists: `test/engine/srs-crosscheck.test.ts`. The text "geobase … not yet checked against PROJ" is stale. |

### 1.2 Tables and columns vs migrations

| Design | Migrations and code |
|---|---|
| `D:368` `chains` has a discovery cursor and a revocation cursor, each with `last_run_at` and `last_error` | The columns exist (`migrations/0001_init.sql:13-20`). Only `revocation_cursor_time` is used (`src/revocations.ts:24`). Status goes to `last_synced_at` and `last_sync_error`, added in `0002_chain_sync_status.sql:96`, which the design never mentions. Seven columns are dead. |
| `D:372` `schemas.field_map` (jsonb) | The column exists (`0001:30`), and the engine returns `fieldMap` (`schema.dart:36`). Discovery never writes it (`src/discovery.ts:40`), so it is always null. |
| `D:378` `schema_chains`: `creator`, `registered_at`, `attestation_count` | The columns exist (`0001:40-42`) and are never written. |
| `D:394` `sync_state.last_run_at`, `last_error` | The columns exist (`0001:89-90`) and are never written. Errors go on the chain (`src/sync.ts:64`). |
| `D:383` `event_time` only, with event-time fields kept in `extras` | Correct since `0003_drop_event_timestamp.sql`. The comment in `0001:1` still says "The five tables of design §8". That is harmless. |
| `D:388` `engine_version`, `rules_version` "rewritten by every reprocess" (also `D:390`) | Skipped on a record with an engine fault, a failed refetch or a Postgres refusal (`src/reprocess.ts`). This is `DM` open question 7. |
| `D:387` `signature_status` takes `verified`, `failed`, `not_verified` | The column check allows all three (`0001:71`). The single-record response schema allows only `not_verified` or null (`src/app.ts:663`). |
| `D:366` "Names are indicative" | They are now fixed by the migrations. The section should point at `migrations/` instead. |

### 1.3 Ingestion and job cadence

| Design | Code |
|---|---|
| `D:408` "Discovery runs daily … A run with a new `rules_version` … starts discovery again from an empty cursor" | Daily is right (`src/main.ts:33`). There is **no discovery cursor**: every run reads every chain's full schema list (`src/discovery.ts:14`). A new rule set reclassifies the stored schemas whose `rules_version` differs (`src/discovery.ts:58-66`). |
| `D:542` "sync intervals … left to the builder" | Decided: sync and its revocation sweep run every 10 min; discovery and reprocess run daily; every job runs once at start, discovery first (`src/main.ts:29-33`, `src/scheduler.ts:55-70`). |
| `D:499` reprocess runs "after an engine or rule-set upgrade" | It also runs **daily on a timer, over every record** (`src/main.ts:33`, `src/reprocess.ts:20-38`). |
| `D:428` step 6 "Upsert records" | `INSERT … ON CONFLICT DO NOTHING`: sync never changes a record that already exists (`src/sync.ts`). This is `DM` open question 6. |
| `D:429` step 7 "…or the run's time budget is used" | There is no time budget. A run goes to its end (`src/main.ts:30-32`). |
| `D:435` revocation cursor is the pair `(revocationTime, id)`; the builder picks the overlap | Only the time is stored. Each sweep starts 3600 s before it with an empty id (`src/revocations.ts:8`, :28). Paging within one run uses the pair. |
| `D:437` "Requests retry with backoff" | 3 attempts, starting at 1 s and doubling (`src/eas-scan.ts:114-127`). Not in the design. |
| `D:210` "an item [that] comes back as an error entry … the pipeline sends that batch's items one at a time" | An error entry inside a batch that succeeded becomes `engine_error` at once (`src/sync.ts:135`). Item-by-item is used only when the whole batch fails twice (`src/engine.ts:117-131`). |
| `D:210`, `D:331` `engine_error` means the engine faulted | Also stored for a record that Postgres refuses even on its own, with a null `detail` (`src/sync.ts:115`). This is `DM` open question 5. |

### 1.4 Engine protocol

| Design | Code |
|---|---|
| `D:224` `info` returns engine version, rule-set version, listed versions and the issue table | Correct in substance. The keys are camelCase (`engineVersion`, `rulesVersion`; `handler.dart:25-26`). |
| `D:225` `classify-schema` returns parsed `fields` | Not returned. It returns `uid`, `indexable`, `generation`, `fieldMap` and `problems` (`schema.dart:33-37`). |
| `D:226` `process` result has `source_srid`, `event_time`, "the two flags" | The keys are `sourceSrid`, `eventTime`, `locationValid` and `compliant`, plus `dataHex`, `signedPackage` and `domainChainId` for a package (`process.dart:89-100`). |
| `D:227` `verify-offchain` (v2) | Not built. The commands are `info`, `classify-schema` and `process` (`handler.dart:76-85`). This is expected. |
| `D:236`, `D:46` "generation … tells the engine which names to read" | `process` ignores the generation. It reads a fixed fallback: `lp_version` else `specVersion`, `location_type` else `locationType` (`process.dart:139`, `schema.dart:76-79`). This is `DM` open question 3. |
| `D:247` `bool` and `address` locations are `invalid_location` | Only an `address`-typed field is special-cased (`process.dart:167`). A `bool` value fails every reader, so the outcome is the same. |
| `D:550` "whether to cap geohash precision" left to the builder | Decided: at most the first 12 characters (`cells.dart:12`, `geohashPrecisionCap`). |

### 1.5 Flags and issue codes

The issue table at `D:329-351` matches `issueKinds` in `packages/index-engine/lib/src/rule_set.dart` (about :136-267) code for code: 18 codes, 6 event-time codes and `event_time_unreadable`. `signature_failed` is marked v2 and is correctly absent. There are no stale codes; `event_timestamp_implausible` appears only as history at `D:321`.

### 1.6 Env vars and deploy

| Design | Code |
|---|---|
| `D:501` names `ADMIN_TOKEN` only; unset turns the admin routes off | True: unset or empty gives 404 (`src/app.ts:487`). The design omits `DATABASE_URL` and `ENGINE_PATH` (both required), `HOST`, `PORT` (default `0.0.0.0:3000`) and `TRUST_PROXY` (`src/main.ts:1-7`). These are documented in `README.md:28-42`. |
| `D:516` Postgres 16+ | Compose runs `postgis/postgis:17-3.5` (`compose.yaml:15`). |
| `D:514`, `D:517` Node 24, Dart 3.11 | True (`mise.toml`, `Dockerfile:5,18,24`). |
| `D:368` "21 chains" in the config | True: `config/chains.json` has 21 entries, 18 of them `synced: true`. The loader is `src/chains.ts:21-50`: a chain dropped from the config keeps its row with `synced = false`. |

### 1.7 Event time

This section is current. `D:315-323` matches `event_time.dart` and the field lists at `rule_set.dart:180-183` (strict `event_timestamp`, `eventTimestamp`; loose `actionDate`, `timestamp`), and ADR 0011. The remaining mentions are history only: `D:321` (old floor), `D:586` (O9), `D:725`, `D:736`. Elsewhere `event_timestamp` survives only as a field name in schema strings, in tests and the API description (`src/app.ts:643`). Those uses are correct.

### 1.8 Other

- `D:4-13`: the status header holds seven revision paragraphs and a "my call" approval rule. `D:9` already says "the code is the truth".
- `D:139` EAS Scan page sizes (300 for schemas, 30 for attestations) match `src/eas-scan.ts:7,50`.
- `D:568`, `D:535`: RPC ingestion is still marked "later". The `onchain-listener` workstream will change this.

---

## 2. What would be lost if the design were archived

### 2.1 Content found nowhere else (not in an ADR, GLOSSARY or code)

1. **Who the service is for, and why** (`D:27-35`): the Garden Crawl Dashboard ETL, the Astral MCP and direct callers, plus the ETL's "what changed since" need.
2. **System assumptions** (`D:82-87`): public and permanent, no truth judgement, mixed chains, an offchain time is whatever its signer wrote.
3. **Goals, non-goals and anti-goals** (`D:89-116`). The anti-goals in particular: no default filling, no second compliance definition in TS, no hard-coded schema UIDs.
4. **Approaches considered** (`D:143-153`). ADR 0001 covers the choice; the trade-off table and the dropped proxy option live only here.
5. **The v2 design**: `POST /v1/schema/register` (`D:411-417`), `POST /v1/attestation/submit` and `/check`, with the refusal reasons and status codes (`D:439-456`), `verify-offchain` (`D:227`), and a v2 reprocess verifying stored packages (`D:431`). The `offchain-onboarding` workstream needs this.
6. **The process model's reasons** (`D:211`, `D:216-218`): the `info` pre-check, process-per-batch over a pool, and the spike lesson of "one request in flight per worker".
7. **EAS Scan behaviour** (`D:125-139`): the signed-package shape of offchain `data`, truncated responses at about 114 KB, flaky testnet 502s, inconsistent `decodedDataJson`. Code comments repeat only fragments.
8. **Planned features not yet designed**: Nominatim geocoding with its usage-policy limits, and the rule that a reprocess must not erase a geocoded geometry (`D:666`, `D:677`). Also IPFS publishing (`D:535`), GraphQL for clients (`D:508`) and an `srs` metre-radius query (`D:699`).
9. **The O6 chain probe table** (`D:602-632`), including **the Base Sepolia EAS version fault** (`D:632`). It matters for v2 signature verification.
10. **The O4 readings table with real-data counts** (`D:588-600`) and the D21 `scaledCoordinates` direction (`D:642`). The rules are in code and in `docs/review/2026-11-18-compliance-rules.md`, but the record counts and the reasons are here.
11. **The ProofMode local-time bug note** (`D:323`).
12. **Code anchors**: about 65 `design §N` comments in `src/`, the engine and `test/` (most often §10.1 ×12, §9.2 ×9, §7.3 ×7, §14 ×7, §9.1 ×6, §4 ×6, §8 ×5). Engine comments also cite O-numbers and D-numbers. If the file moves or its sections are renumbered, these anchors break.

### 2.2 Pure history and process narrative (safe to drop or freeze)

- The revision header, `D:4-13`.
- §17 "Decisions from the 2026-11-18 review" (`D:570-715`), apart from the table content listed in 2.1. It holds the O1-O9 outcome log, the "Decided after the third adversarial review" and "Decided on 2026-11-19/20" lists, and superseded rules (`transform_failed`, `geometry_valid`, D1/D3 reversals).
- §18 "Calls Claude made" (`D:717-783`). Entirely an approval ledger.
- Every inline "**(my call)**", "decided by the user, <date>" and "(Until 2026-11-20 …)" aside: roughly 150 such markers, mainly in §7.3 and §10.1.
- §13 Build order (`D:528-537`). Done.
- §15 Spec questions (`D:554-560`). Answered and reflected in ADRs 0004 and 0009.
- §14 "Left to the builder" (`D:539-552`). Most of it is now decided in code (see 1.1, 1.3, 1.4).
- Spike and measurement narrative (`D:127-140`, `D:151`, `D:214-216`).

---

## 3. Is `data-model.md` still accurate?

Yes on substance. It was evidently written against the code and records its own disagreements with the design as "Open questions". Each was re-checked against `a57426e`:

| `DM` | Status |
|---|---|
| `DM:5` "The code on `feat/2-geo-index-v1` is the truth" | **Stale**: that branch is merged. Read "main". |
| `DM:13` "Only the key columns are shown" | **Inaccurate**: the ER diagram also shows `name`, `testnet`, `synced`, `generation`, `geom`, `extras` and others. Either reword it as "key and frequently used columns" or show keys only. |
| `DM:28` `eas_scan_url` "null when not synced" | **Loose**: `null` means the chain has no EAS Scan endpoint. A chain can have a URL and still be unsynced (`src/chains.ts:26-29`). |
| `DM:149` "Only an item that fails alone becomes `engine_error`" | **Incomplete**: an error entry inside a batch that succeeded also becomes `engine_error` directly (`src/sync.ts:135`). |
| `DM:159` the only special case is "Schema types the location field address?" | Accurate. A `bool` falls through the readers to `invalid_location`. |
| `DM:180` GeoJSON reader types | Matches `rule_set.dart:15-26`. |
| `DM:183-184` pair readers | Matches `rule_set.dart:30-45`. |
| `DM:182` geohash uses its first 12 characters | Matches `cells.dart:12`. |
| `DM:271-287` event time | Matches ADR 0011 and `rule_set.dart:180-183`. Current. |
| `DM:293-314` issue table | Matches `rule_set.dart`. |
| `DM:405`, `DM:461`, `DM:558` advisory locks, sweep from one hour before the cursor | Matches `src/jobs.ts:92-101` and `src/revocations.ts:8`. |
| `DM:469`, `DM:479`, `DM:481` limit clamp, `MULTIPOLYGON`, antimeridian split | Matches `src/app.ts:437` and `src/record-list.ts:29,180`. |
| `DM:612-619` open questions 1-8 | **All still true** (verified: `src/discovery.ts:14,40`, `src/revocations.ts:28`, `process.dart:139`, `src/sync.ts:115,135`, `src/reprocess.ts`, `src/app.ts:663`). These are product or tech-debt questions. They belong in GitHub issues, not in a diagram doc. |
| Missing | The scheduler cadence (10 min / daily / daily, run at start) is not drawn. 3.2 and 3.3 say the timers call the same entry points but give no intervals. |

**Maintenance.** The file is hand-maintained. Nothing generates it, and it cites function names (`storePage`, `_placePair`, `listRecords`) that will drift.

- **Could be generated:** the ER diagram (1.1) and the column-writer matrices (1.2, 1.3, 3.4) could come from `migrations/` plus a schema dump, for example `pg_dump --schema-only` fed to a Mermaid ER script. The issue table (2.8) could come from the engine's `info` output, or simply point at `GET /v1/issue/list`.
- **Should be trimmed:**
  - Parts 2.2-2.6 restate engine logic that ADRs 0002, 0006, 0009 and 0010 and `rule_set.dart` already hold.
  - 3.5 duplicates the OpenAPI parameter descriptions at `src/app.ts:700-751`.
  - Move the open questions to issues.
- **Should stay:** 1.1 (ER), 1.2 (who writes which `records` column), 2.1 (attestation to record), 2.9-2.10 (state machines), 3.6-3.8 (sequences). These are the parts that are hard to read off the code.

---

## 4. Recommendation for the design doc

**Archive with a banner, plus a new, short architecture overview.** Do not rewrite the design in place.

- The design is a decision log layered over a spec. Its stale parts sit in the data model and ingestion, which the code and `data-model.md` already state correctly. Rewriting it in place would lose the history that ADRs cite (ADR 0011:28 cites "design §7.3, O9").
- Keep the file at its current path so that about 65 `design §N` code comments still resolve. Freeze its section numbering. Add a top banner:
  - "Point-in-time design, built as v1 on 2026-12-02. Not maintained. For current architecture see `docs/architecture.md`; for decisions see `docs/adr/`; for vocabulary see `GLOSSARY.md`; where this disagrees with code, code wins."
  - A list of the known-stale sections: §8 chain columns, §9.1 cursor, §9.2 steps 6-7, §14.
- Before freezing, **move out** the content that lives only here (section 2.1):
  - The v2 design (§9.1 register, §9.3, `verify-offchain`) goes to `offchain-onboarding`'s issue or spec.
  - Geocoding, IPFS and RPC notes go to issues.
  - The Base Sepolia EAS version fault goes to an issue or a code comment in `config/chains.json` handling.
  - Users, assumptions, goals and anti-goals go into the new overview.
- Optionally, a follow-up can rewrite the code's `design §N` anchors to point at ADRs, the overview or the code, then retire the file entirely.

### What a ~150-line `docs/architecture.md` needs

1. **Purpose and users** (about 10 lines): the dashboard ETL, the MCP and direct callers; what "public and permanent" means; the main goal of discovery plus independent re-verification.
2. **Assumptions, non-goals, anti-goals** (about 15 lines). Condensed from `D:82-116`.
3. **Component diagram** (one Mermaid diagram plus about 10 lines):
   - EAS Scan (one GraphQL endpoint per chain) flows to the jobs (discover, sync with revocation sweep, reprocess), then to the engine (NDJSON over stdio, one process per batch), then to PostGIS, then to the read API (OGC Features plus REST) and admin.
   - Mark v2 and later sources as dashed.
4. **Engine contract** (about 15 lines): the three commands with their real input and output keys, the batch and retry rule, the `info` pre-check, and that an error entry becomes `engine_error`. Link ADR 0001 and ADR 0002.
5. **Record lifecycle** (about 20 lines): every attestation becomes a record (ADR 0003); the two flags and the location pass running first (ADR 0006, ADR 0010); event time (ADR 0011); `updated_at` semantics; insert-only sync; revocation via the sweep; reprocess never worsens a record. Link `data-model.md` §2.1 and §2.9.
6. **Data model summary** (about 15 lines): the five tables and their keys (ADR 0005), and that `migrations/` is the source of truth. Link `data-model.md` for column detail. Note the dead columns until they are dropped.
7. **Jobs and scheduling** (about 15 lines): cadence (start, 10 min, daily), advisory locks, synchronous admin triggers with 409, EAS Scan paging (30 / 300, halving, retry with backoff), the one-hour revocation overlap, no time budget.
8. **Read API map** (about 20 lines): a route table pointing to `/openapi.json` for parameters; collections (ADR 0007); times (ADR 0008); list defaults; the `updated_since` consumer contract; the 409 on an ambiguous UID.
9. **Configuration and deploy** (about 10 lines): the env vars from `src/main.ts:1-7`, `config/chains.json`, and a link to `docs/deploy.md`.
10. **Not yet built** (about 10 lines): offchain intake, `verify-offchain`, geocoding, RPC listener, GraphQL, IPFS. Each line links its issue, not prose.
11. **Map of docs** (about 5 lines): ADRs for "why", GLOSSARY for words, `data-model.md` for tables, the frozen design and `docs/review/` for history.
