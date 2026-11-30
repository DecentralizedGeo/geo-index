#!/usr/bin/env node
// A stub engine: the compiled engine under a later rule set. `info` reports
// another rule-set version, and `classify-schema` finds the marked schema not
// indexable, as a later rule set can (ADR 0004), with no generation, as the
// engine gives every schema it finds not indexable.
import { unindexableUnderLaterRuleSet } from '../engine.ts';
import { relayCompiledEngine } from './relay.ts';

await relayCompiledEngine((response, request) => {
  if (request.cmd === 'info') return { ...response, result: { ...response.result, rulesVersion: `${response.result.rulesVersion}-later` } };
  if (request.cmd === 'classify-schema' && response.result.uid === unindexableUnderLaterRuleSet) {
    return { ...response, result: { ...response.result, indexable: false, generation: null } };
  }
  return response;
});
