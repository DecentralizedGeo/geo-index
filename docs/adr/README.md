# Architecture decision records

One file per settled decision, with its context, the options rejected and the consequences. Vocabulary follows [GLOSSARY.md](../../GLOSSARY.md).

**ADRs are living.** When a decision changes, edit its ADR in place: add a dated note saying what changed and why (as in 0004, 0006 and 0008), and bump `last_updated` in the front matter. Write a new ADR only for a new decision. A link or reference fix needs no note.

| ADR | Decision |
|---|---|
| [0001](0001-protocol-knowledge-lives-in-a-dart-engine.md) | Protocol knowledge lives in a compiled Dart engine |
| [0002](0002-engine-does-all-location-work-and-the-supported-srs-list-is-closed.md) | The engine does all location work, and the supported SRS list is closed |
| [0003](0003-every-attestation-gets-a-record-flagged-never-dropped.md) | Every attestation on an indexable schema gets a record, flagged and never dropped |
| [0004](0004-indexable-and-generation-are-read-from-field-names.md) | Indexable and generation are read from field names alone |
| [0005](0005-records-keyed-by-chain-and-uid.md) | A record is keyed by chain and attestation UID, and an EAS Scan offchain record takes its endpoint's chain |
| [0006](0006-two-flags-and-issues-geometry-is-read-not-flagged.md) | Records carry two flags and their issues; whether a record has a geometry is read, not flagged |
| [0007](0007-ogc-api-features-one-collection-per-schema.md) | Records are served through OGC API Features, with one collection per schema across chains |
| [0008](0008-times-out-as-unix-seconds-filters-in-rfc-3339.md) | Responses give times in Unix seconds; time filters take RFC 3339 |
| [0009](0009-compliance-is-judged-against-the-claimed-spec-version.md) | Compliance is judged against the spec version a record claims |
| [0010](0010-both-passes-run-every-check-location-pass-first.md) | Both passes run every check, and the location pass runs first |
| [0011](0011-event-time-is-parsed-from-extras.md) | Event time is parsed from extras |
