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

### Actions

**Verify**:
Confirm that an attestation is authentic: its signature if it is offchain, the chain if it is onchain.
_Avoid_: validate, check

**Validate**:
Judge a record's location and its conformance to the Location Protocol spec. Validating is what sets the location-valid and compliant flags.
_Avoid_: verify

**Check**:
Verify and validate an attestation together.

### Attestations and records

**Attestation**:
A signed EAS object, onchain or offchain. It exists whether or not the index knows about it.

**Record**:
The index's entry for one attestation: the attestation together with the geometry and flags the index derived from it. Records are what the API serves.
_Avoid_: attestation (for the index's entry), feature, row

**Type**:
Where a record's attestation lives: onchain or offchain.

**Source**:
Where the index got a record's attestation: from EAS Scan, or by direct submission to geo-index.
_Avoid_: origin (that word is used for schemas)

**Location-valid**:
Said of a record whose location value is geospatially valid for its stated location type. A record that is not location-valid is kept and flagged, and is left out of list queries unless the caller asks for it.
_Avoid_: valid (unqualified), invalid

**Compliant**:
Said of a record that fully conforms to the Location Protocol spec for its stated version: the minimal fields are present with the correct data types, the values meet that version's rules, and the version is a real one. It describes form, never whether the claim is true.
_Avoid_: valid, verified, trusted

**Signed package**:
The JSON object that carries an offchain attestation together with its signature and signer, as EAS tools produce it.
_Avoid_: envelope, signed envelope

**Signature status**:
Whether the index has verified an offchain record's signature itself: verified, failed, or not verified. An onchain record has none.

**Canonical fields**:
The four Location Protocol base fields of a record, plus its event timestamp when it has one, under their current names, whatever the schema called them. Their values are kept exactly as attested.

**Extras**:
Every other field of a record's attestation, under the schema's own names.

**Issue**:
One finding about a record: about its values, or about how the index obtained or read it. It says which flag it affects, if any.
_Avoid_: warning, error, problem (that word is for schemas)

**Undecodable**:
Said of a record whose attestation data cannot be read against its schema. It is kept, with both flags false.

**Event time**:
When the attested event happened, as opposed to when the attestation was made.

**Testnet**:
Said of a chain, and of every record on it, that is a test network and not a main network.

### Schemas

**Schema**:
The three inputs that define an EAS schema: a schema string, a resolver address and a revocable flag. Its UID is a hash of those three and is the same on every chain.

**Indexable**:
Said of a schema whose string has fields named exactly `srs`, `location`, and `location_type` or `locationType`, whatever their data types. It is the only condition for a schema's attestations to be indexed.
_Avoid_: compliant (that word is for records), approved, whitelisted

**Generation**:
Which version of the Location Protocol spec a schema's field names match: legacy, 0.1 or 0.2. Every indexable schema has exactly one. Descriptive only.
_Avoid_: tier, version

**Problem**:
One way a schema deviates from its generation's spec. Descriptive only.

**Origin**:
How the index first learned of a schema: found on EAS Scan, looked up for a submission, or registered with the index.
_Avoid_: source (that word is for records)

**Rule set**:
The versioned set of rules the engine uses to classify schemas and validate records. Records can be reprocessed when it changes.

**Registered onchain**:
Said of a schema that exists in a chain's EAS schema registry.

**Registered with the index**:
Said of a schema whose three inputs were submitted to geo-index directly. It says nothing about any chain.
_Avoid_: registered (unqualified)
