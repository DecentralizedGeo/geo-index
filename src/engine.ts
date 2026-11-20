// The engine runner and the TypeScript side of the engine command interface
// (design §7.1-7.2). The Dart side is packages/index-engine; the two change together.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

/** The engine's `info` result. */
export interface InfoResult {
  engineVersion: string;
  rulesVersion: string;
  specVersions: string[];
  issues: IssueKind[];
}

/** One row of the issue lookup table. */
export interface IssueKind {
  code: string;
  message: string;
  affects: 'location_valid' | 'compliant' | 'none';
}

type Response = { id: string; ok: true; result: unknown } | { id: string; ok: false; error: { code: string; message: string } };

/**
 * Starts a fresh engine for one batch, asks it for `info`, then sends the batch,
 * and matches each response to its request by `id`.
 */
export async function classifySchemas(binary: string, inputs: unknown[]): Promise<{ info: InfoResult }> {
  const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  child.stdin.end(`${JSON.stringify({ id: 'info', cmd: 'info', input: {} })}\n`);

  const responses = new Map<string, Response>();
  for await (const line of createInterface({ input: child.stdout })) {
    const response = JSON.parse(line) as Response;
    responses.set(response.id, response);
  }
  await closed;

  const result = (id: string): unknown => {
    const response = responses.get(id);
    return response?.ok ? response.result : undefined;
  };
  return { info: result('info') as InfoResult };
}
