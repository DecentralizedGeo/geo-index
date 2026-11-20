import { expect, test } from 'vitest';
import { classifySchemas } from '../../src/engine.ts';
import { engineBinary } from '../support/engine.ts';

test('the compiled engine answers info with the spec versions and the issue lookup table', async () => {
  const { info } = await classifySchemas(engineBinary, []);

  expect(info.specVersions).toEqual(['0.1', '0.2.0']);
  expect(info.issues).toContainEqual({ code: 'engine_error', message: 'The engine faulted on the item.', affects: 'location_valid' });
  expect(typeof info.engineVersion).toBe('string');
  expect(typeof info.rulesVersion).toBe('string');
});
