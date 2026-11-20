# Recorded EAS Scan responses

Requests and responses recorded from live EAS Scan GraphQL endpoints, replayed by the fake EAS Scan server in `test/support/fake-eas-scan.ts`. The fake answers only the recorded request, so a query that changes needs a new recording.

| File | What it is |
|---|---|
| `schema-page.request.json` | The body discovery sends for a schema page (`src/eas-scan.ts`). |
| `sepolia-schema-page.json` | The response from `https://sepolia.easscan.org/graphql`, 2026-11-20: 30 schemas, all indexable. |
| `optimism-schema-page.json` | The response from `https://optimism.easscan.org/graphql`, 2026-11-20: 4 schemas, 3 of them also on Sepolia. |
| `telos-schema-page.json` | The response from `https://telos.easscan.org/graphql`, 2026-11-20: an empty page, as on a chain with no location schemas. |

Each response file is the body exactly as received. To re-record, send the request body to the endpoint and save what comes back.
