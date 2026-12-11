// The Tech tab's taxonomy panel tells a read failure apart from "no categories" (src/components/tech/taxonomyData.ts · #3780 D-6).
// The hub is answered by an axios adapter (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import axios, { AxiosError, type AxiosAdapter } from 'axios';
import { fetchCats } from '../src/components/tech/taxonomyData';

let reply: { status: number; data: unknown } = { status: 200, data: { data: [] } };
const adapter: AxiosAdapter = async (cfg) => {
  const res = { data: reply.data, status: reply.status, statusText: String(reply.status), headers: {}, config: cfg, request: {} };
  if (reply.status >= 400) throw new AxiosError(`status ${reply.status}`, String(reply.status), cfg, {}, res);
  return res;
};
axios.defaults.adapter = adapter;

test('a list comes back sorted · an empty list stays empty', async () => {
  reply = { status: 200, data: { data: [{ category: 'b', count: 1, title: null }, { category: 'a', count: 0, title: 'A' }] } };
  const list = await fetchCats();
  assert.ok(Array.isArray(list));
  assert.deepEqual(list.map((c) => c.category), ['a', 'b']);
  reply = { status: 200, data: { data: [] } };
  assert.deepEqual(await fetchCats(), []);
});

test('a read failure is "failed", not an empty list', async () => {
  reply = { status: 500, data: { error: 'boom' } };
  assert.equal(await fetchCats(), 'failed');
});
