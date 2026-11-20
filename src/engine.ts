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

/** A schema: the three inputs that define it, and the input of `classify-schema`. */
export interface Schema {
  schema: string;
  resolver: string;
  revocable: boolean;
}

/** What `classify-schema` returns. */
export interface ClassifySchemaResult {
  uid: string;
  indexable: boolean;
  generation: 'legacy' | '0.1' | '0.2' | null;
  /** From each base field's current name, and `event_timestamp`, to the schema's own name for it, for each one the schema has. */
  fieldMap: Partial<Record<'lp_version' | 'srs' | 'location_type' | 'location' | 'event_timestamp', string>>;
  /** The schema's problem codes. */
  problems: string[];
}

/** A `process` item: an attestation's data, ABI hex or an offchain attestation's signed package, its schema string and its time. */
export interface ProcessItem {
  schema: string;
  data: string;
  /** The attestation's time in Unix seconds, which bounds a plausible event time. */
  time: number;
}

/** One finding about a record; the issue lookup table gives its message and the flag it affects. */
export interface Issue {
  code: string;
  field: string | null;
  detail: string | null;
}

/** What `process` returns for one item. */
export interface ProcessResult {
  /** The four base fields under their current names, as attested. */
  base: { lp_version: string | null; srs: string | null; location_type: string | null; location: string | string[] | null };
  /** The event timestamp as attested, a decimal string, or null when the schema has none. */
  eventTimestamp: string | null;
  /** The event time derived from the event timestamp, in Unix seconds, or null. */
  eventTime: number | null;
  /** Every other decoded field by the schema's own name: integers as decimal strings, bytes and addresses as lower-case hex. */
  extras: Record<string, unknown>;
  /** GeoJSON in CRS84, or null when none is derived. */
  geometry: { type: string; coordinates: unknown } | null;
  sourceSrid: number | null;
  locationValid: boolean;
  compliant: boolean;
  issues: Issue[];
  /** When the data was a signed package: the ABI data in its `sig.message.data`. */
  dataHex?: string;
  /** When the data was a signed package: the package exactly as received. */
  signedPackage?: string;
  /** When the data was a signed package: the chain id its signed domain names. */
  domainChainId?: number;
}

/**
 * What `process` returns in place of a result for an item the engine faulted on:
 * an error entry. The runner gives one too, with no code, to an item whose batch
 * the engine fails when it is sent alone.
 */
export interface ProcessError {
  error: { code: string | null; message: string };
}

type Request = { id: string; cmd: string; input: unknown };
type Response = { id: string; ok: true; result: unknown } | { id: string; ok: false; error: { code: string; message: string } };

/** Classifies each schema of a batch, one `classify-schema` request per schema. */
export async function classifySchemas(
  binary: string,
  inputs: Schema[],
): Promise<{ info: InfoResult; results: ClassifySchemaResult[] }> {
  const result = await runBatch(
    binary,
    inputs.map((input, i) => ({ id: String(i), cmd: 'classify-schema', input })),
  );
  return { info: result('info') as InfoResult, results: inputs.map((_, i) => result(String(i)) as ClassifySchemaResult) };
}

/** Asks the engine for `info` alone. */
export async function engineInfo(binary: string): Promise<InfoResult> {
  return (await runBatch(binary, []))('info') as InfoResult;
}

/**
 * Processes a page of attestations as one `process` request, whose results keep
 * the items' order. A batch the engine fails is tried once more, then sent one
 * item at a time (design §7.1), so that only an item the engine fails alone
 * gets an error entry in place of its result.
 */
export async function processAttestations(
  binary: string,
  items: ProcessItem[],
): Promise<{ results: (ProcessResult | ProcessError)[] }> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return { results: await processBatch(binary, items) };
    } catch {
      // Tried again, then item by item below.
    }
  }
  const results: (ProcessResult | ProcessError)[] = [];
  for (const item of items) {
    try {
      results.push(...(await processBatch(binary, [item])));
    } catch (error) {
      results.push({ error: { code: null, message: (error as Error).message } });
    }
  }
  return { results };
}

async function processBatch(binary: string, items: ProcessItem[]): Promise<(ProcessResult | ProcessError)[]> {
  const result = await runBatch(binary, [{ id: 'process', cmd: 'process', input: { items } }]);
  return (result('process') as { results: (ProcessResult | ProcessError)[] }).results;
}

/**
 * Starts a fresh engine for one batch, asks it for `info`, then sends the batch,
 * and matches each response to its request by `id`.
 */
async function runBatch(binary: string, batch: Request[]): Promise<(id: string) => unknown> {
  const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'inherit'] });
  const requests = [{ id: 'info', cmd: 'info', input: {} }, ...batch];
  // An engine that exits before reading every request is reported below as
  // missing responses, so the broken pipe needs no handling of its own.
  child.stdin.on('error', () => {});
  child.stdin.end(requests.map((request) => `${JSON.stringify(request)}\n`).join(''));

  // Both are awaited together, so an engine that cannot start rejects the batch.
  const [responses] = await Promise.all([readResponses(child.stdout), once(child, 'close')]);

  return (id) => {
    const response = responses.get(id);
    if (!response) throw new Error(`engine gave no response to request ${id}`);
    if (!response.ok) throw new Error(`engine refused request ${id}: ${response.error.code} ${response.error.message}`);
    return response.result;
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
