#!/usr/bin/env node
// A stub engine: the compiled engine, except that it returns no geometry for
// the set-apart attestation, as a later rule set can for a location the
// compiled engine maps. No such rule change is known.
import { setApartAttestation } from '../engine.ts';
import { recorded } from '../fake-eas-scan.ts';
import { relayCompiledEngine } from './relay.ts';

const attestations: { id: string; data: string }[] = JSON.parse(recorded(`${setApartAttestation.page}.json`)).data.attestations;
const setApart = attestations.find((attestation) => attestation.id === setApartAttestation.uid)?.data;

await relayCompiledEngine((response, request) =>
  request.cmd !== 'process'
    ? response
    : {
        ...response,
        result: {
          results: response.result.results.map((result: object, i: number) =>
            request.input.items[i].data === setApart ? { ...result, geometry: null } : result,
          ),
        },
      },
);
