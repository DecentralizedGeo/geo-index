# geo-index

An index of attestations that carry Location Protocol fields, served so that third parties can discover them and independently re-verify them.

## Language

### Services

**The index**:
This service, geo-index.
_Avoid_: indexer, indexing service

**EAS Scan**:
The external service the index reads attestations and schemas from, one endpoint per chain.
_Avoid_: indexer, EAS indexer

**The engine**:
The part of the index that holds all Location Protocol knowledge: it decodes attestation data, classifies schemas, validates records, derives geometry and (in v2) verifies offchain signatures. Nothing outside it defines compliance.
_Avoid_: indexer, validator

### Actions

**Verify**:
Confirm that an attestation is authentic: its signature if it is offchain, the chain if it is onchain.
_Avoid_: validate, check

**Validate**:
Judge a record's location and its conformance to the Location Protocol spec. Validating is what sets the location-valid and compliant flags.
_Avoid_: verify

**Check**:
Verify and validate an attestation without storing it. The range check and bounds check are steps of validating a location, not this action.

### Operations

**Discovery**:
Finding indexable schemas on each synced chain's EAS Scan endpoint and storing them.
_Avoid_: rescan, crawl

**Sync**:
Fetching new attestations on indexable schemas from EAS Scan and storing a record for each.

**Revocation sweep**:
Fetching revocations from EAS Scan for attestations the index holds records of, and marking those records revoked.

**Reprocess**:
Running the engine again over stored records: after the engine or the rule set changes, or to retry a record that could not be fetched, decoded or processed. In v2 it also verifies stored signed packages.

**Ingestion**:
Bringing schemas and attestations into the index: discovery, sync and direct submission.

### Attestations and records

**Attestation**:
A signed EAS object, onchain or offchain. It exists whether or not the index knows about it.

**Record**:
The index's entry for one attestation: the attestation together with the geometry and flags the index derived from it. Records are what the API serves.
_Avoid_: attestation (for the index's entry), feature, row

**Type**:
Where a record's attestation lives: onchain or offchain.
_Avoid_: type for the location type (say "location type")

**Source**:
Where the index got a record's attestation: from EAS Scan, or by direct submission to geo-index.
_Avoid_: origin (that word is for schemas)

**Attester**:
The address that made an attestation. For an offchain attestation it is the address that signed it.
_Avoid_: prover, creator (that word is for schemas)

**Attestation time**:
When the attestation was made: its block time if onchain, the time its signer wrote if offchain.

**Revoked**:
Said of a record whose attestation the index knows to be revoked. The index learns of revocations only from EAS Scan, so a revoked offchain attestation that EAS Scan does not report still shows as live. A revoked record is kept; list queries leave it out unless the caller asks otherwise.

**Location**:
The attested value of a record's `location` base field, in whatever form its location type says. It is what location-valid judges.
_Avoid_: geometry (for the attested value)

**Location type**:
The attested value of a record's `location_type` base field: the name of the form the location is written in, such as `geojson-point` or `h3`. The stated location type is the authority for how the location is read.
_Avoid_: type (unqualified)

**Axis order**:
Which coordinate of a location comes first, longitude or latitude. The location type fixes it, except for `wkt`, where the SRS does, and a text pair, where only the numbers can prove it.

**Text pair**:
A location written as two numbers in text. Under a location type that does not fix their order, the index derives a geometry only when the numbers prove the order.

**SRS**:
The attested value of a record's `srs` base field. For a location that holds coordinates, it names the spatial reference system they are written in. An `h3` or `geohash` location is a cell whose system the encoding fixes, and an address has none, so for these the SRS does not affect the geometry. An SRS never names a system the location is to be transformed into.
_Avoid_: CRS, SRID (for the attested value)

**Supported SRS list**:
The closed list of spatial reference systems the index can derive a geometry from.
_Avoid_: closed list, supported list (unqualified)

**Resolves**:
Said of an SRS that the index can map to a system on the supported SRS list. `gps` and `WGS84` resolve, although they are not identifiers. Resolving a shorthand code such as `EPSG:4326` is how the index normalizes it internally.

**Unsupported SRS**:
An SRS that does not resolve. The index derives no geometry from coordinates written under one. It does not affect an `h3` or `geohash` location, which gets its geometry regardless. The record can still be location-valid and compliant.
_Avoid_: unresolved

**Unreadable SRS**:
An unsupported SRS from which no EPSG code or CRS84 form can be taken, such as free text. The index reads coordinates under it as degrees only to check their range; it derives no geometry from them.
_Avoid_: unresolved

**Geometry**:
The shape the index derives from a record's location, in CRS84 (on the WGS84 globe, longitude first) whatever the SRS. It is the form the index stores and serves. Its kind is a point, a line or a polygon. A spatial query works from the geometry, never from the attested location under its SRS; a query that needs metres converts the geometry for that query. A record has one geometry or none.
_Avoid_: location (for the derived shape)

**Location-valid**:
Said of a record whose location value is geospatially valid for its stated location type. It is judged from the location and its location type; the SRS matters only where it decides the axis order (for `wkt`) or the range the numbers must fall in. A record that is not location-valid is kept and flagged. Being location-valid does not mean the index has a geometry for the record: an address is location-valid with none.
_Avoid_: valid (unqualified). Use "invalid" only to mean not location-valid, never for a compliance failure.

**Mappable**:
Said of a record the index has a geometry for, whether or not it is revoked. List queries return only mappable records unless the caller asks otherwise. It is read from the geometry, not stored as a flag.

**Compliant**:
Said of a record that passes every check of the Location Protocol spec version it claims, where that version is one the rule set lists: its base fields are present under that version's names, their values are written as that version requires and are compliant, and the record is location-valid. A record stays compliant when a newer spec version is released. Legacy records, which have no version field, are never compliant. It describes form, never whether the claim is true.
Also said of a single base-field value (a compliant `srs`, a compliant location type) that meets the rule for its field in the record's claimed version, as the rule set applies it. A record is compliant only if all four of its base-field values are. Where the spec leaves a rule to implementers, as with whether shorthand `srs` codes are accepted, the rule set decides.
_Avoid_: valid, verified, trusted

**Flag**:
One of the two judgements the index records about a record: location-valid and compliant.
_Avoid_: flag for other true-or-false facts, such as testnet or revocable

**Version**:
The attested value of a record's `lp_version` base field (a 0.1 schema's `specVersion`, read under the same name), naming the spec version the attestation claims. A record is judged for compliance against the version it claims. The rule set lists the versions it can judge, 0.1 and 0.2.0 today, each written as `major.minor` or `major.minor.patch`. A version it does not list is unknown. A record claiming one is not compliant until the rule set adds that version and the record is reprocessed.
_Avoid_: generation (that word is for schemas), invalid version

**Location type registry**:
The spec's list of location types, which can differ between spec versions. The rule set fixes which location types are compliant for each version it lists, starting from that version's registry. For 0.1 and 0.2.0 it is the same fourteen: the 0.2 registry's nine, bare `geojson`, `point`, `line`, `polygon` and `coordinate-decimal+lat-lon`. Bare `coordinate-decimal`, though in the 0.1 registry, is not among them. The suffix in `geojson-point`, `geojson-line` and `geojson-polygon` labels the geometry kind, and `point`, `line` and `polygon` hold GeoJSON of that kind; each must hold the kind it names.

**Raw data**:
A record's attestation data exactly as the index received it, ABI-encoded, before decoding. An offchain record also keeps its signed package. Both are kept so that anyone can re-verify the record.

**Signed package**:
The JSON object that carries an offchain attestation together with its signature and signer, as EAS tools produce it.
_Avoid_: envelope, signed envelope

**Signature status**:
Whether the index has verified an offchain record's signature itself: verified, failed, or not verified. An onchain record has none.

**Base fields**:
The four Location Protocol base fields of a record (`lp_version`, `srs`, `location_type`, `location`), under their current names, whatever the schema called them. Their values are kept exactly as attested. Only these fields decide whether a record is compliant.
_Avoid_: canonical fields, minimal fields

**Event timestamp**:
The attested value of a record's event-time field, an optional composable field. It is kept exactly as attested in the record's extras, under the schema's own name for it (`event_timestamp`, `eventTimestamp`, `actionDate`, `timestamp` and the like). It is not a base field and never affects compliance.
_Avoid_: timestamp (unqualified)

**Extras**:
Every other field of a record's attestation, under the schema's own names.

**Issue**:
One finding about a record: about its values, or about how the index obtained or read it. It says which flag it affects, if any.
_Avoid_: warning, error, problem (that word is for schemas)

**Undecodable**:
Said of a record whose attestation data cannot be read against its schema. It is kept, with both flags false.

**Unfetchable**:
Said of a record whose attestation data EAS Scan could not return. It is kept, with both flags false.

**Engine fault**:
The engine failing on one attestation, as opposed to reporting on it. The record is kept, with both flags false.

**Event time**:
When the attested event happened, as opposed to when the attestation was made: one instant, in Unix seconds, that the index reads from the first event timestamp that gives one. The index does not judge whether it is plausible.

**Issue lookup table**:
The table that maps each issue code to its message and to the flag it affects. A record stores each issue's code, the field it concerns and any detail; the table gives the code's meaning.

**Testnet**:
Said of a chain, and of every record on it, that is a test network and not mainnet.

**Supported chain**:
A chain the index knows: it is listed, and an offchain attestation for it can be accepted. Not every supported chain is synced.

**Synced chain**:
A supported chain that has an EAS Scan endpoint, so the index polls it for schemas and attestations.
_Avoid_: enabled chain, configured chain

### Schemas

**Schema**:
The three inputs that define an EAS schema: a schema string, a resolver address, and whether its attestations are revocable. Its UID is a hash of those three and is the same on every chain.

**Indexable**:
Said of a schema whose string has fields named exactly `srs`, `location`, and `location_type` or `locationType`, whatever their data types. It is the only condition for a schema's attestations to be indexed.
_Avoid_: compliant (that word is for records and their base-field values), approved, whitelisted

**Generation**:
Which era of Location Protocol field names a schema uses: legacy (before the spec), 0.1 or 0.2, with a new one only when a spec version renames fields. Every indexable schema has exactly one. It tells the index which field names to read. It never blocks indexing and does not decide compliance on its own; a legacy schema has no version field, so its records are never compliant.
_Avoid_: tier, version (that word is for the attested `lp_version`)

**Problem**:
One way a schema departs from the spec, such as a base field other than `location` that is not a `string`. A problem never blocks indexing. Only base-field names drawn from more than one spec version stop a schema's records from being compliant; every other departure shows up in each record's own checks.

**Origin**:
How the index first learned of a schema: found on EAS Scan, or registered with the index. It never changes.
_Avoid_: source (that word is for records)

**Rule set**:
The versioned set of rules the engine uses to classify schemas and validate records. Records can be reprocessed when it changes.

**Registered onchain**:
Said of a schema that exists in a chain's EAS schema registry.

**Registered with the index**:
Said of a schema whose three inputs were submitted to geo-index directly. It says nothing about any chain.
_Avoid_: registered (unqualified), except as the `origin` value `registered`

### Read API

**List query**:
A read-API request that returns many records, through a collection or the REST list route, as opposed to fetching one record by its UID.

**Collection**:
A set of records the read API serves as one layer: every record, or every record on one schema across all chains.

## Relationships

- A **Record** is identified by its chain and its attestation UID together; the same UID can exist on two chains.
- A **Schema** has one UID on every chain, so its **Collection** spans chains.
- A **Record** has at most one **Geometry**. A record that is not **location-valid** has none.
- A **Record** that is not **location-valid** is never **compliant**.
- Every **Record** whose data decodes goes through two passes. The first, the location pass, judges leniently whether its **Location** is valid for its **Location type**, decides **location-valid**, and derives the **Geometry** where it can. The second, the compliance pass, runs the spec's validation flow strictly for the **Version** the record claims, and records the compliance **Issues**. Neither pass stops early: every check runs, and every issue found is recorded. A record with no version, or an unknown one, has its other base-field values checked against every version the rule set lists, with an issue only where all of them reject the value. A record is **compliant** when the compliance pass finds no issue that affects compliant and the location pass finds it location-valid. An **Undecodable** or **Unfetchable** record, or one the engine faulted on, goes through neither pass.
- A **Schema**'s **Generation** says which field names to read; the **Version** a record claims says which rules judge it.
- Every false **Flag** is explained by at least one **Issue**: a record that is not location-valid carries one that affects location-valid, and a location-valid record that is not compliant carries one that affects compliant.
