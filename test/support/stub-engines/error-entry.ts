#!/usr/bin/env node
// A stub engine: the compiled engine, except that `process` returns an error
// entry for the marked attestation, as the engine does for an item it faults on.
import { markedAttestation } from '../engine.ts';
import { recorded } from '../fake-eas-scan.ts';
import { relayCompiledEngine } from './relay.ts';

const page: { id: string; data: string }[] = JSON.parse(recorded('sepolia-proofmode-page-1.json')).data.attestations;
const marked = page.find((attestation) => attestation.id === markedAttestation)?.data;

await relayCompiledEngine((response, request) =>
  request.cmd !== 'process'
    ? response
    : {
        ...response,
        result: {
          results: response.result.results.map((result: unknown, i: number) =>
            request.input.items[i].data === marked ? { error: { code: 'LP_ENGINE_FAULT', message: 'The stub engine marks this item.' } } : result,
          ),
        },
      },
);
