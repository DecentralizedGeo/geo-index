#!/usr/bin/env node
// A stub engine: the compiled engine, except that `process` returns an error
// entry for each marked attestation, as the engine does for an item it faults on.
import { markedAttestations } from '../engine.ts';
import { recorded } from '../fake-eas-scan.ts';
import { relayCompiledEngine } from './relay.ts';

const marked = new Set(
  Object.values(markedAttestations).map(({ uid, page }) => {
    const attestations: { id: string; data: string }[] = JSON.parse(recorded(`${page}.json`)).data.attestations;
    return attestations.find((attestation) => attestation.id === uid)?.data;
  }),
);

await relayCompiledEngine((response, request) =>
  request.cmd !== 'process'
    ? response
    : {
        ...response,
        result: {
          results: response.result.results.map((result: unknown, i: number) =>
            marked.has(request.input.items[i].data) ? { error: { code: 'LP_ENGINE_FAULT', message: 'The stub engine marks this item.' } } : result,
          ),
        },
      },
);
