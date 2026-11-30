import { fileURLToPath } from 'node:url';

/** Where `mise run engine:build` puts the compiled engine. */
export const engineBinary = fileURLToPath(new URL('../../packages/index-engine/build/lp_engine', import.meta.url));

/**
 * The stub engines of seam B (spec, Testing Decisions), each selected as a
 * service's `enginePath`. They speak the engine command interface.
 */
export const stubEngines = {
  /** Fails `info`: it exits without answering. */
  failingInfo: fileURLToPath(new URL('./stub-engines/failing-info.sh', import.meta.url)),
  /** The compiled engine, except that `process` returns an error entry for each marked attestation. */
  errorEntry: fileURLToPath(new URL('./stub-engines/error-entry.ts', import.meta.url)),
  /** The compiled engine, except that `info` reports another rule-set version. */
  otherRulesVersion: fileURLToPath(new URL('./stub-engines/other-rules-version.ts', import.meta.url)),
  /** The compiled engine, except that the geometry it returns for the set-apart attestation is one Postgres refuses. */
  refusedGeometry: fileURLToPath(new URL('./stub-engines/refused-geometry.ts', import.meta.url)),
  /** The compiled engine, except that it exits without answering a `process` batch that holds the set-apart attestation. */
  failingBatch: fileURLToPath(new URL('./stub-engines/failing-batch.ts', import.meta.url)),
  /** The compiled engine, except that it returns no geometry for the set-apart attestation. */
  lostGeometry: fileURLToPath(new URL('./stub-engines/lost-geometry.ts', import.meta.url)),
  /** The compiled engine under a later rule set: `info` reports another rule-set version, and one schema is no longer indexable. */
  laterRuleSet: fileURLToPath(new URL('./stub-engines/later-rule-set.ts', import.meta.url)),
};

/** The schema the later-rule-set stub finds not indexable: ProofMode, `0xde87be8a…`. */
export const unindexableUnderLaterRuleSet = '0xde87be8a0b537bf996e1a623a3f98aaa51aad3b3362b56c3fac10fd81582ba81';

/** The attestations the error-entry stub marks, each with the recorded page it is on: one onchain, one offchain. */
export const markedAttestations = {
  /** The second on Sepolia's ProofMode page 1. */
  onchain: { uid: '0x311c1843e27c3b5d8c0ad2bfd3d3877585b6d08bd5bf08f630799802bc235ded', page: 'sepolia-proofmode-page-1' },
  /** The seventh on Base Sepolia's ProofMode page 2, whose data is its signed package. */
  offchain: { uid: '0x52950aaf43a908fbe4d71a26f535e8e1a53b8db3542eeca5dff64ff47c8de7fb', page: 'base-sepolia-proofmode-page-2' },
};

/** The attestation the refused-geometry, failing-batch and lost-geometry stubs set apart: the second on Base Sepolia's ProofMode page 1. */
export const setApartAttestation = { uid: '0xb36b521323939c8b9b713a3795b0c857856fd5d727963ca51cbf20ada1333fe9', page: 'base-sepolia-proofmode-page-1' };
