#!/usr/bin/env node
// A stub engine: the compiled engine, except that it exits without answering a
// `process` batch that holds the set-apart attestation, as an engine does
// whose process dies on an item outside its per-item guard. No location is
// known that the compiled engine fails a whole batch on.
import { setApartAttestation } from '../engine.ts';
import { recorded } from '../fake-eas-scan.ts';
import { relayCompiledEngine } from './relay.ts';

const attestations: { id: string; data: string }[] = JSON.parse(recorded(`${setApartAttestation.page}.json`)).data.attestations;
const setApart = attestations.find((attestation) => attestation.id === setApartAttestation.uid)?.data;

await relayCompiledEngine((response, request) => {
  if (request.cmd === 'process' && request.input.items.some((item: { data: string }) => item.data === setApart)) process.exit(1);
  return response;
});
