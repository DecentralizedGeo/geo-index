import { fileURLToPath } from 'node:url';

/** Where `mise run engine:build` puts the compiled engine. */
export const engineBinary = fileURLToPath(new URL('../../packages/index-engine/build/lp_engine', import.meta.url));
