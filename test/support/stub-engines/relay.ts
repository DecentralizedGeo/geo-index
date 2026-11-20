// What the stub engines built on the compiled engine share: they run it over
// their own stdin and edit its responses on the way out.
import { execFileSync } from 'node:child_process';
import { engineBinary } from '../engine.ts';

// A stub reads the command interface's JSON loosely: it edits responses it does not otherwise check.
type Json = any;

/**
 * Reads every request line from stdin, runs the compiled engine over them, and
 * writes each response line after `edit` has seen it beside its request.
 */
export async function relayCompiledEngine(edit: (response: Json, request: Json) => Json): Promise<void> {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const requests = new Map<string, Json>();
  for (const line of input.split('\n').filter(Boolean)) {
    const request = JSON.parse(line);
    requests.set(request.id, request);
  }
  const output = execFileSync(engineBinary, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });
  for (const line of output.split('\n').filter(Boolean)) {
    const response = JSON.parse(line);
    process.stdout.write(`${JSON.stringify(edit(response, requests.get(response.id)))}\n`);
  }
}
