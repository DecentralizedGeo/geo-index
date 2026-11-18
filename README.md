# geo-index

Query geospatial records from any blockchain network, as long as they follow the base data model of the [Location Protocol](https://spec.decentralizedgeo.org/introduction/overview/). Search by area, time or attester, across every supported chain at once.

- **Geospatial first.** Each attestation's location becomes a geometry, so records can be searched by area and loaded straight into GIS tools through OGC API Features. A plain REST API offers the same queries.
- **Multi-chain.** Attestations are gathered from every supported network, mainnet and testnet, and can be queried together or filtered by chain.
- **A shared location model.** Every indexed record carries the same Location Protocol base fields, so records from different schemas can be queried side by side. Each record is flagged for whether it fully complies with the spec.
- **Independently verifiable.** Records keep their original attestation data, so anyone can discover them here and re-verify them without trusting the index. The index does not judge whether a claim is true; consumers decide which attesters and schemas they trust.

It is a Node/TypeScript server with PostGIS, and uses the [`location_protocol`](https://github.com/DecentralizedGeo/location-protocol-dart) Dart library, compiled to a native engine, for everything protocol-specific.

**Status: design approved, nothing built yet.** The repository holds a project scaffold and design documents only. See the [design](docs/design/2026-11-17-location-index-api-design.md), the [glossary](GLOSSARY.md) and the rest of [docs/](docs/README.md).

## Development

Requires Node 24 and pnpm 11. Both versions are pinned in `mise.toml`, so with [mise](https://mise.jdx.dev/) installed, `mise install` sets them up.

Install dependencies:

```bash
pnpm install
```

Run the tests:

```bash
pnpm exec vitest run
```

Type-check:

```bash
pnpm exec tsc --noEmit
```

The same commands are defined as mise tasks: `mise run test`, `mise run lint`, `mise run build` and `mise run dev`.
