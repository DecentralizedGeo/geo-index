# Issues to post for #38 — approval summary

Drafts: `<slug>/issue-draft.md`. 19 issues in total (4 epics/standalone + sub-issues), plus 1 in location-protocol-dart.

## Item 1 — `api-swagger`: epic "Interactive API reference, CORS and rate limiting"
Complete the generated OpenAPI document, serve self-hosted Scalar at /docs/, open CORS on public routes with a POST opt-in, add a shared 300/min per-IP rate limit behind a correctly trusted proxy, and fix two OGC conformance gaps.
1. A complete, tested OpenAPI document
2. Self-hosted Scalar reference at /docs/ (blocked by 1)
3. Shared rate limiting behind a trusted proxy
4. Open CORS on public routes, with POST opt-in (blocked by 3)
5. datetime and event_time accept empty open ends (bug)
6. REST record list: self link and absolute next link

## Item 3 — `docs-tightening`: epic "Tighten documentation"
API consumers first; docs as code in the OpenAPI descriptions Scalar renders; archive cited history, delete uncited; add an operator runbook section.
1. API consumer guide in the OpenAPI document (blocked by item-1 sub-issues 1 and 2)
2. Archive history, fix stale claims, add the operator section

## Item 4 — `offchain-onboarding`: epic "v2: onboard offchain attestations"
Anyone can submit one EAS offchain signed package (server or browser); it is verified in the engine and stored in the same collections. Records keyed by (chain, UID, attester) to stop UID squatting (ADR 0005 amendment; 26 old offchain feature ids return 404). Schema registration included; offchain revocation out (documented).
1. Key offchain records by chain, UID and attester
2. Engine verify-offchain (blocked by upstream issue, 1)
3. Verify stored offchain packages on reprocess (blocked by 1, 2)
4. Offchain intake routes /check and /submit (blocked by 1, 2, 3, 7, item-1 sub-issues 3 and 4)
5. Schema registration with the index (blocked by item-1 sub-issues 3 and 4)
6. Hide future-dated records from the default list
7. ADR 0012 and submitter docs
Upstream (location-protocol-dart): "Keyless offchain verifier, offchain version 1, and tolerance of real EAS packages" (blocks 2)

## Item 5 — `onchain-listener`: two standalone issues
- "Sync onchain attestations within minutes: faster EAS Scan sync with a safe cursor" — 1-min sync, hourly discovery, 15 s request timeout, gated 120 s cursor overlap fixing a same-second skip.
- "Research: an RPC log source for onchain attestations" — for the maintainer's own exploration, not an agent ticket.

## After posting
A comment on #38 linking the four epics/issues.
