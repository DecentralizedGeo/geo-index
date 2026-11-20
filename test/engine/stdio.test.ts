// The compiled engine's stdio protocol (design §7.1): a line that holds no request does not stop it (QA round 2).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { expect, test } from 'vitest';
import { engineBinary } from '../support/engine.ts';

/** Sends the compiled engine these stdin lines, then closes its stdin: its stdout lines, parsed, and its exit code. */
async function converse(lines: string[]): Promise<{ responses: unknown[]; exitCode: number | null }> {
  const child = spawn(engineBinary, [], { stdio: ['pipe', 'pipe', 'ignore'] });
  child.stdin.on('error', () => {});
  child.stdin.end(lines.map((line) => `${line}\n`).join(''));
  const responses: unknown[] = [];
  const [exitCode] = await Promise.all([
    once(child, 'close').then(([code]) => code as number | null),
    (async () => {
      for await (const line of createInterface({ input: child.stdout })) responses.push(JSON.parse(line));
    })(),
  ]);
  return { responses, exitCode };
}

const info = JSON.stringify({ id: 'info', cmd: 'info', input: {} });

test('the engine skips a blank or whitespace-only line, answering nothing for it, and keeps serving', async () => {
  const { responses, exitCode } = await converse(['', '   \t', info]);

  expect(responses).toEqual([expect.objectContaining({ id: 'info', ok: true })]);
  expect(exitCode).toBe(0);
});

test('the engine answers a line that is not a JSON request object with an error response of no id, and keeps serving', async () => {
  const { responses, exitCode } = await converse(['hello', '[1]', info]);

  const refused = { id: null, ok: false, error: { code: 'LP_BAD_REQUEST', message: expect.any(String) } };
  expect(responses).toEqual([refused, refused, expect.objectContaining({ id: 'info', ok: true })]);
  expect(exitCode).toBe(0);
});
