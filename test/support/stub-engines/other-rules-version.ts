#!/usr/bin/env node
// A stub engine: the compiled engine, except that `info` reports another
// rule-set version, as the engine does after its rule set changes.
import { relayCompiledEngine } from './relay.ts';

await relayCompiledEngine((response, request) =>
  request.cmd !== 'info' ? response : { ...response, result: { ...response.result, rulesVersion: `${response.result.rulesVersion}-next` } },
);
