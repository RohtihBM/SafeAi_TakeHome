import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePort } from './port.js';

test('port configuration accepts valid ports and rejects invalid values', () => {
  assert.equal(parsePort(undefined), 3000);
  assert.equal(parsePort('8080'), 8080);
  for (const value of ['', ' ', '0', '-1', '1.5', '65536', 'abc', 'Infinity']) {
    assert.throws(() => parsePort(value), /PORT must/);
  }
});
