// The engine runner and the TypeScript side of the engine command interface
// (design §7.1-7.2). The Dart side is packages/index-engine; the two change together.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';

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

/** The input of `classify-schema`: a schema's three defining inputs. */
export interface ClassifySchemaInput {
  schema: string;
  resolver: string;
  revocable: boolean;
}

/** What `classify-schema` returns. */
export interface ClassifySchemaResult {
  uid: string;
  indexable: boolean;
  generation: 'legacy' | '0.1' | '0.2' | null;
}

type Response = { id: string; ok: true; result: unknown } | { id: string; ok: false; error: { code: string; message: string } };

/**
 * Starts a fresh engine for one batch, asks it for `info`, then sends the batch,
 * and matches each response to its request by `id`.
 */
export async function classifySchemas(
  binary: string,
  inputs: ClassifySchemaInput[],
): Promise<{ info: InfoResult; results: ClassifySchemaResult[] }> {
  const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'inherit'] });
  const requests = [
    { id: 'info', cmd: 'info', input: {} },
    ...inputs.map((input, i) => ({ id: String(i), cmd: 'classify-schema', input })),
  ];
  // An engine that exits before reading every request is reported below as
  // missing responses, so the broken pipe needs no handling of its own.
  child.stdin.on('error', () => {});
  child.stdin.end(requests.map((request) => `${JSON.stringify(request)}\n`).join(''));

  // Both are awaited together, so an engine that cannot start rejects the batch.
  const [responses] = await Promise.all([readResponses(child.stdout), once(child, 'close')]);

  const result = (id: string): unknown => {
    const response = responses.get(id);
    if (!response) throw new Error(`engine gave no response to request ${id}`);
    if (!response.ok) throw new Error(`engine refused request ${id}: ${response.error.code} ${response.error.message}`);
    return response.result;
  };
  return {
    info: result('info') as InfoResult,
    results: inputs.map((_, i) => result(String(i)) as ClassifySchemaResult),
  };
}

async function readResponses(stdout: Readable): Promise<Map<string, Response>> {
  const responses = new Map<string, Response>();
  for await (const line of createInterface({ input: stdout })) {
    const response = JSON.parse(line) as Response;
    responses.set(response.id, response);
  }
  return responses;
}
