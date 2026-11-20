#!/usr/bin/env node
// A stub engine: the compiled engine, except that the geometry it returns for
// the set-apart attestation is a point with a Z coordinate, which Postgres
// refuses: the geometry column is in two dimensions. The compiled engine
// leaves an altitude out of the geometry, and no location is known whose
// record Postgres refuses.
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
            request.input.items[i].data === setApart ? { ...result, geometry: { type: 'Point', coordinates: [-74.006, 40.7128, 10] } } : result,
          ),
        },
      },
);
