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
  /** The compiled engine, except that `process` returns an error entry for the marked attestation. */
  errorEntry: fileURLToPath(new URL('./stub-engines/error-entry.ts', import.meta.url)),
  /** The compiled engine, except that `info` reports another rule-set version. */
  otherRulesVersion: fileURLToPath(new URL('./stub-engines/other-rules-version.ts', import.meta.url)),
};

/** The attestation the error-entry stub marks: the second on Sepolia's recorded ProofMode page 1. */
export const markedAttestation = '0x311c1843e27c3b5d8c0ad2bfd3d3877585b6d08bd5bf08f630799802bc235ded';
