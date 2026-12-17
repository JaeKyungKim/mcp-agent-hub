// The port helper of the tests (free-port.ts) — when the system offers a port it has offered before, the helper asks again.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

import { freePort } from './free-port';

test('a port the system offers twice is given out once', async () => {
  const offered = [5001, 5001, 5001, 5002];
  const opened = mock.method(net, 'createServer', () => {
    const port = offered.shift();
    return { once: () => {}, listen: (_p: number, _h: string, ok: () => void) => ok(), address: () => ({ port }), close: (done: () => void) => done() };
  });
  try {
    assert.deepEqual([await freePort(), await freePort()], [5001, 5002]);
    assert.equal(opened.mock.callCount(), 4);
  } finally {
    opened.mock.restore();
  }
});
