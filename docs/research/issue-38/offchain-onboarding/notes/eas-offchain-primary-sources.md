# EAS offchain attestations: primary-source notes

Researched 2026-12-04. No repo edits besides this file. "Not found" means I looked and could not find it.

Pinned refs used below (abbreviated in URLs as shown):

- SDK = `ethereum-attestation-service/eas-sdk` @ `9ebc43fc0345679c8a521a1f497592015b9deb17` (master head; latest tag seen `v2.10.0`)
- CONTRACTS = `ethereum-attestation-service/eas-contracts` @ `e6e970286ff18bbdfc5d8eff2742c5ece46040e4` (master head; package.json 1.9.0, tags up to v1.4.0)
- DOCS = `ethereum-attestation-service/eas-docs-site` @ `d4d3116003bcd77554c5a147e88a27fc03b19242` (source of docs.attest.org; the live site is a JS SPA, so I read the markdown source)
- INDEXER = `ethereum-attestation-service/eas-indexing-service` @ `9490bfac2868ace6fb67a517d5dfff3ad71e746a` (the public repo for EAS Scan's indexing; the EAS Scan frontend and its `/offchain/store` handler are NOT in a public repo I could find)
- Live GraphQL: `POST https://easscan.org/graphql` (introspected and queried 2026-12-04; results are a point-in-time observation, not a spec)

URL shorthand: `SDK/src/offchain/offchain.ts` = `https://github.com/ethereum-attestation-service/eas-sdk/blob/9ebc43fc0345679c8a521a1f497592015b9deb17/src/offchain/offchain.ts`. Same pattern for the others.

## 1. Offchain versions (legacy v0, v1, v2)

Source: `SDK/src/offchain/offchain.ts` lines 23-114 (enum `OffchainAttestationVersion { Legacy=0, Version1=1, Version2=2 }` and `OFFCHAIN_ATTESTATION_TYPES`).

EIP-712 type definitions (all use domain name `"EAS Attestation"`):

| Version | primaryType | Fields, in order |
|---|---|---|
| 0 legacy | `Attestation` (older), later `Attest` | `schema bytes32, recipient address, time uint64, expirationTime uint64, revocable bool, refUID bytes32, data bytes`. The SDK lists three accepted legacy shapes: primaryType `Attestation`/type `Attestation`; primaryType `Attestation`/type `Attest`; primaryType `Attest`/type `Attest`. |
| 1 | `Attest` | `version uint16` + the v0 fields |
| 2 | `Attest` | `version uint16` + the v0 fields + `salt bytes32` (appended last) |

What v2 adds: a `salt` (bytes32), random by default (`randomBytes(32)`) in `signOffchainAttestation` for version >= 2 (`SDK/src/offchain/offchain.ts` lines 201-204). SDK CHANGELOG 1.4.0: "Add customizable salt to offchain attestations to reduce the chance of predictable UIDs (which may be abused in some very specific use-cases)" (`https://github.com/ethereum-attestation-service/eas-sdk/blob/9ebc43fc0345679c8a521a1f497592015b9deb17/CHANGELOG.md`). CHANGELOG 1.4.2: "Remove nonce from serialization/deserialization of offchain attestations". Older stored packages therefore carry a stray `message.nonce` that is not in `types` (seen in DOCS examples and in live EAS Scan rows).

Offchain UID per version (`Offchain.getOffchainUID`, `SDK/src/offchain/offchain.ts` lines 290-358). All are `solidityPackedKeccak256` (packed, not ABI-padded) over:

- v0: `bytes schema, address recipient, address attester=0x0, uint64 time, uint64 expirationTime, bool revocable, bytes32 refUID, bytes data, uint32 0`
- v1: `uint16 version` prepended to the v0 list.
- v2: `uint16 version, bytes schema, address recipient, address 0x0, uint64 time, uint64 expirationTime, bool revocable, bytes32 refUID, bytes data, bytes32 salt, uint32 0`.

Quirks worth knowing:
- `schema` is hashed as `hexlify(toUtf8Bytes(schema))`, i.e. the UTF-8 bytes of the `0x...` hex string, not the 32 raw bytes.
- The attester slot is hard-coded to the zero address, so the UID does not commit to the signer. Two different signers producing identical content (v0/v1, or v2 with the same salt) get the same UID. Combined with revocation being keyed by revoker (section 3), "UID + attester" is the real identity.
- The UID does not commit to chainId or contract address either.

`verifyOffchainAttestationSignature(attester, attestation)` (`SDK/src/offchain/offchain.ts` lines 243-274 plus `typed-data-handler.ts` lines 150-185, `https://github.com/ethereum-attestation-service/eas-sdk/blob/9ebc43fc0345679c8a521a1f497592015b9deb17/src/offchain/typed-data-handler.ts`):
1. Recomputes the UID from `message` fields and returns `false` if `attestation.uid` differs. But it uses `this.version` (the version the `Offchain` instance was constructed with), not `attestation.version`. So a verifier must construct `Offchain` with the right version for the package (README example does `new Offchain(cfg, OffchainAttestationVersion.Version2)`).
2. Tries each accepted type shape for that version (legacy has three). For each: domain check, primaryType check, `types` deep-equal check, zero-address attester check, then ECDSA recovery.
3. Domain check is non-strict for offchain (`strict=false`): `name` ("EAS Attestation"), `chainId` and `verifyingContract` must equal the `Offchain` instance's config; `version` is taken from the attestation itself and is NOT checked. Mismatch throws `InvalidDomain` (it throws, it does not return false).
4. Signer check: `verifyTypedData(domain, types, message, sig)` recovers an address and compares it (checksummed) to the `attester` argument. So `signer == attester` is enforced against the caller-supplied attester; the package's own `signer` field is not read by this function.
5. Does not check `expirationTime`, `time` sanity, revocation, schema existence, or that `data` decodes.

EIP-1271 / smart-contract-wallet signers: not supported by the SDK. Verification is ECDSA recovery only (`verifyTypedData` from ethers). A search of the SDK repo for "1271" hits only `src/legacy/typechain/hardhat.d.ts`, nothing in `src/offchain`. The contracts do use EIP-1271 for onchain *delegated* attestations (`contracts/eip1271/EIP1271Verifier.sol` imports OZ `SignatureChecker`, `https://github.com/ethereum-attestation-service/eas-contracts/blob/e6e970286ff18bbdfc5d8eff2742c5ece46040e4/contracts/eip1271/EIP1271Verifier.sol`), but that path is not used for offchain packages. The package format only has `r, s, v`, so a 1271 signature (arbitrary bytes) cannot be represented anyway.

## 2. EIP-712 domain

- Offchain domain: `{ name: "EAS Attestation", version: <contract version string>, chainId, verifyingContract: <EAS contract address> }` (`SDK/src/offchain/offchain.ts` lines 185-192; `SDK/src/offchain/offchain-utils.ts` hard-codes `'EAS Attestation'` when uncompacting).
- This differs from the contract's own EIP-712 domain, whose name is `"EAS"` (`EAS.sol` constructor `EIP1271Verifier("EAS", "1.4.0")`, `https://github.com/ethereum-attestation-service/eas-contracts/blob/e6e970286ff18bbdfc5d8eff2742c5ece46040e4/contracts/EAS.sol` line 81; SDK `versions.ts`: `EIP712_NAME = 'EAS'`). So the onchain `eip712Domain()` name cannot be used for offchain; only version/chainId/address are shared.
- Version varies by deployment. Contract source: v1.0.0 `EIP712Verifier("EAS","1.0.0")`, v1.1.0 `"1.1.0"`, v1.2.0, v1.3.0 `"1.3.0"`, v1.4.0 `"1.4.0"` (constructors read at each tag under `https://github.com/ethereum-attestation-service/eas-contracts/blob/<tag>/contracts/EAS.sol`; v0.26.0 has no tag with that file layout, not found). SDK keeps a list `EIP712_VERSIONS = ['0.26','1.0.0','1.0.1','1.0.2','1.1.0','1.2.0','1.3.0','1.4.0']` (`SDK/src/offchain/versions.ts`).
- Live checks (eth_call to public RPCs, 2026-12-04):
  - Ethereum mainnet EAS `0xA1207F3BBa224E2c9c3c6D5aF63D0eb1582Ce587`: `version()` (0x54fd4d50) reverts; legacy `VERSION()` (0xffa1ad74) returns `"0.26"`; `eip712Domain()` (0x84b0196e) reverts.
  - Base EAS predeploy `0x4200000000000000000000000000000000000021`: `version()` returns `"1.4.1-beta.3"`; `VERSION()` reverts; `eip712Domain()` reverts. So `1.4.1-beta.3` is real and, if the SDK builds the domain from `version()`, that is the string used.
- Onchain read: `Semver.version()` returns the version string (`contracts/Semver.sol`, `https://github.com/ethereum-attestation-service/eas-contracts/blob/e6e970286ff18bbdfc5d8eff2742c5ece46040e4/contracts/Semver.sol` line 33); the SDK reads it via `getVersion()` = `legacyVersion()` (tries `VERSION()`) falling back to `contract.version()`, and builds the offchain domain from that (`SDK/src/eas.ts` lines 168-174, 716-728). `getDomainSeparator()` on the contract is the *onchain* ("EAS") separator, not the offchain one. `eip712Domain()` (ERC-5267) is not available on the two deployments I probed; I did not check others.
- Real-world drift: live EAS Scan mainnet rows for the same contract have domain.version `"0.26"` (788 of the 1000 most recent offchain rows I sampled), `"1.0.1"` (206) and `"1.2.0"` (6), all with verifyingContract `0xA1207F...` on chainId 1. Only the first matches the contract's actual `VERSION()`. Because the SDK's offchain check ignores `domain.version`, these all verify with the SDK as long as the signature was made over whatever string is in the package. An indexer must therefore treat `domain.version` as untrusted/informational and rebuild the typed data from the package's own `domain` when recovering the signer.

## 3. Offchain revocation and timestamps

Contract (`CONTRACTS/contracts/EAS.sol`, lines 76-77, 334-358, 391-393, 724-751; `IEAS.sol` lines 105, 111):
- `revokeOffchain(bytes32 data) returns (uint64)` and `multiRevokeOffchain(bytes32[] data)` call `_revokeOffchain(msg.sender, data, time)`.
- Storage: `mapping(address revoker => mapping(bytes32 data => uint64))`. So it is keyed by (revoker, data) with `revoker = msg.sender`. Only the attester's own revocation counts for that attester's attestation, because the verifier looks up `getRevokeOffchain(attester, uid)`. Anyone can write a revocation under their own address for any UID; it has no effect on anyone else's key.
- No existence, revocable-flag, or signature checks; reverts `AlreadyRevokedOffchain` if already revoked by that revoker.
- `getRevokeOffchain(address revoker, bytes32 data) view returns (uint64)`; 0 means not revoked.
- Event: `RevokedOffchain(address indexed revoker, bytes32 indexed data, uint64 indexed timestamp)` (all three indexed).
- Smart-wallet note (inference from the above): `msg.sender` is the wallet contract if the wallet calls EAS directly, so a smart-wallet attester would need a 1271-less way to sign anyway (section 1).
- `timestamp(bytes32 data)` / `multiTimestamp(bytes32[])`: global mapping `data -> uint64` (NOT keyed by caller); first write wins, `AlreadyTimestamped` otherwise; `getTimestamp(bytes32)`; event `Timestamped(bytes32 indexed data, uint64 indexed timestamp)` (no caller in the event).

EAS Scan (live GraphQL introspection and queries, 2026-12-04):
- `Attestation` fields include `id, data, decodedDataJson, recipient, attester, time, timeCreated, expirationTime, revocationTime, refUID, revocable, revoked, txid, schemaId, ipfsHash, isOffchain, schema`. Offchain rows carry `revoked` / `revocationTime` (I found rows with `isOffchain:true, revoked:true, revocationTime:1693206131`).
- Separate `OffchainRevocation` type: `id, from, uid, txid, timestamp`; separate `Timestamp` type: `id, from, txid, tree, timestamp`. Queries `offchainRevocations`, `timestamps` exist. At query time `aggregateOffchainRevocation` count = 32 versus 13,775 offchain attestations total, so offchain revocation is rare.
- How the flag is set (INDEXER `utils.ts` lines 495-523, `https://github.com/ethereum-attestation-service/eas-indexing-service/blob/9490bfac2868ace6fb67a517d5dfff3ad71e746a/utils.ts`): on each `RevokedOffchain` log it records `uid` from topics, `timestamp` from topics[3], and `from: tx.from` (the transaction sender, not the `revoker` topic), then runs `attestation.updateMany({ where: { id: uid, isOffchain: true, attester: from } , data: { revoked: true, revocationTime } })`. So EAS Scan only flags a revocation if the revoking tx sender equals the stored attester. For a relayed or smart-wallet tx (tx.from is a bundler/relayer, revoker topic is the wallet) this would not match. This is read from code, not tested.
- `scripts/checkOffchainRevocation.ts` in the same repo shows the intended check: `getRevokeOffchain(attestation.attester, uid)` and nonzero means revoked.
- Revocation is relevant only if the attestation had `revocable: true`, but the contract does not enforce it; the indexer does not check it either (in the code I read).

## 4. Publishing to EAS Scan, share URL, GraphQL

- Default is private: DOCS `docs/tutorials/storing-offchain-data.md`: "by default, all offchain attestations are made `private`. The EASSCAN server doesn't even know that it exists" (`https://github.com/ethereum-attestation-service/eas-docs-site/blob/d4d3116003bcd77554c5a147e88a27fc03b19242/docs/tutorials/storing-offchain-data.md`). "Publish to IPFS" in the UI "pin[s] the attestation to IPFS and then index[es] it for the EASSCAN explorer"; if kept private it "remains invisible on the explorer" (DOCS `docs/easscan/offchain.md`).
- Store HTTP API: not in docs. Seen only in official example apps: `POST https://sepolia.easscan.org/offchain/store`, `Content-Type: application/json`, body `{ filename: "eas.txt", textJson: JSON.stringify(pkg) }` where `pkg` is the `AttestationShareablePackageObject` (`{ sig, signer }`); response type `{ error: string|null, ipfsHash: string|null, offchainAttestationId: string|null }` (`https://github.com/ethereum-attestation-service/eas-is-true/blob/8db4a766b8ca53f1e85492a76ef003407ea3f575/utils/utils.ts` lines 8-33). The base URL is per chain (`<chain>.easscan.org`; mainnet is `easscan.org`). I did not POST to production, so I did not confirm request/response behavior, validation, or auth. A second example (`eas-rps-frontend` @ 8faaee1, `src/utils/utils.ts`) posts the same body to its own backend, not EAS Scan.
- Share URL: SDK `createOffchainURL(pkg)` returns `` `/offchain/url/#attestation=${encodeURIComponent(base64)}` `` where base64 = `zipAndEncodeToBase64(pkg)`: compact array -> `JSON.stringify` (bigint to string) -> `pako.deflate(level 9)` (zlib deflate, so use `pako.inflate`) -> standard base64 via `js-base64` (`SDK/src/offchain/offchain-utils.ts`, `https://github.com/ethereum-attestation-service/eas-sdk/blob/9ebc43fc0345679c8a521a1f497592015b9deb17/src/offchain/offchain-utils.ts`). `decodeBase64ZippedBase64(base64)` reverses it (caller must `decodeURIComponent` the fragment first). Compact tuple order: `[contractVersion, chainId, verifyingContract, r, s, v, signer, uid, schema, recipient("0" if zero), time, expirationTime, refUID("0" if zero), revocable, data, 0(reserved), offchainVersion?, salt?]`; missing `offchainVersion` (index 16) means Legacy (v0). The fragment is client-side only; the docs say the server never sees it.
- Example share URLs live in DOCS `docs/easscan/offchain.md`.
- GraphQL: yes, `attestations(where:{isOffchain:{equals:true}})` returns offchain rows. `data` for an offchain row is the full package as a JSON string: `{"sig":{version,uid,domain,primaryType,message,types,signature{v,r,s}},"signer":"0x..."}`. `decodedDataJson` is EAS Scan's decoding of `message.data` using the schema. `txid` is `""` for offchain rows. `ipfsHash` is non-empty for most (13,254 of 13,775 offchain rows at query time) but empty for some recent ones (about half of the newest-1000 sample), so do not rely on it. Oldest un-pinned offchain row seen was timeCreated 1694072757; newest pinned seen was 1785639275.
- In the 1000-row sample, all rows had `signer == attester` (case-insensitive) and versions: v2 with salt (~99%), v1 without salt (6 rows). I saw no v0 rows. A sample is not a guarantee.
- `timeCreated` equalled `time` on the two rows I inspected in full (not checked across the sample); `time` is a signer-chosen value in the signed message, not trusted time (docs: offchain "lack a verifiable timestamp"; use `timestamp()` onchain, DOCS `docs/easscan/offchain.md`).
- Timestamping several offchain UIDs: EAS Scan merkle-izes the UIDs and timestamps only the root (DOCS `docs/easscan/utilities.md`, "Timestamping Offchain Attestations"; `Timestamp.tree` field above). A per-UID `getTimestamp(uid)` therefore only works if that UID was timestamped individually.

## 5. Private data / merkle

No separate offchain version or type. SDK `PrivateData` (`SDK/src/private-data.ts`) builds a merkle tree; the attestation itself is an ordinary attestation whose schema is `bytes32 privateData` and whose ABI-encoded `data` holds the root (README "Example: Creating an Attestation with Private Data", `https://github.com/ethereum-attestation-service/eas-sdk/blob/9ebc43fc0345679c8a521a1f497592015b9deb17/README.md`). DOCS `docs/core--concepts/privacy.md`: one "attest[s] to the merkle root onchain or offchain". So `data` is still ABI-decodable per schema (a single bytes32); an indexer cannot tell it is a merkle root except by schema convention or UI (EAS Scan renders it specially). The leaves/proofs are shared out of band and are not part of the package.

## 6. Limits / abuse guidance on the offchain store

Not found. DOCS (faqs, easscan/offchain, tutorials/storing-offchain-data) state no size, rate, or validation limits for `/offchain/store`; the handler's source is not public in the repos I checked. Only qualitative statements: EAS is "free to use" (DOCS `docs/quick--start/faqs.md`). Treat store contents as unauthenticated, spam-prone input and verify signatures yourself.

## Not verified / gaps

- EAS Scan frontend/back-end source for `/offchain/store` (validation, size limit, whether it verifies the signature before indexing).
- The "1.0.1" and "1.2.0" domain strings on mainnet: I do not know why they appear (frontend using a different version label than the contract's `VERSION()`).
- Per-chain `version()` for deployments other than mainnet and Base.
