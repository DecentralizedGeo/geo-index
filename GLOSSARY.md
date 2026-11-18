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
Said of a record whose location value is geospatially valid. A record that is not location-valid is kept and flagged, and is not served by queries.
_Avoid_: valid (unqualified), invalid

**Compliant**:
Said of a record that fully conforms to the Location Protocol spec for its stated version: the minimal fields are present with the correct data types, the values are valid, and the version is a real one. It describes form, never whether the claim is true.
_Avoid_: valid, verified, trusted

**Testnet**:
Said of a chain, and of every record on it, that is a test network and not a main network.

### Schemas

**Schema**:
The three inputs that define an EAS schema: a schema string, a resolver address and a revocable flag. Its UID is a hash of those three and is the same on every chain.

**Indexable**:
Said of a schema whose string has the location fields (`srs`, `location`, and `location_type` or `locationType`), whatever their data types. It is the only condition for a schema's attestations to be indexed.
_Avoid_: compliant (that word is for records), approved, whitelisted

**Generation**:
Which version of the Location Protocol spec a schema's field names match: legacy, 0.1 or 0.2. Descriptive only.
_Avoid_: tier, version

**Problem**:
One way a schema deviates from its generation's spec. Descriptive only.

**Registered onchain**:
Said of a schema that exists in a chain's EAS schema registry.

**Registered with the index**:
Said of a schema whose three inputs were submitted to geo-index directly. It says nothing about any chain.
_Avoid_: registered (unqualified)
