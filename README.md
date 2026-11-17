# geo-index

A schema-agnostic index and query API for [Location Protocol](https://spec.decentralizedgeo.org/introduction/overview/) attestations. It is a from-scratch alternative to the Astral API, built on a Node/TypeScript server with the [`location_protocol`](https://github.com/DecentralizedGeo/location-protocol-dart) Dart library compiled to a native engine.

**Status: research phase.** The repository holds a project scaffold and design documents only. See [docs/](docs/README.md).

## Development

Tools and tasks are defined in `mise.toml` and run through `devflow`:

```bash
devflow deps
```

```bash
devflow test
```

```bash
devflow lint
```
