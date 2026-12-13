import { assertApiCalls } from './helpers/api-assertions.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRootCommand } from '../src/root.js';
import { createMemoryIO } from './helpers/io.js';
import { createMockApiClient, createTestFactory, type ApiCall } from './helpers/factory.js';

function command(calls: ApiCall[], response: unknown = { status: 'unknown' }) {
  const root = createRootCommand(createTestFactory({ io: createMemoryIO(), apiClient: createMockApiClient(calls, response) }));
  root.exitOverride();
  root.configureOutput({ writeErr() {}, writeOut() {} });
  return root;
}

test('generated Computer actions forward the named Browser, body and replay key once', async () => {
  const calls: ApiCall[] = [];
  const actions = [{ type: 'click', x: 12, y: 34 }];
  await command(calls, { status: 'unknown' })
    .parseAsync(['browsers', 'computer', 'checkout / europe', '--body', JSON.stringify({ actions }),
      '--idempotency-key', 'click-once'], { from: 'user' });
  assertApiCalls(calls, [{ method: 'post', path: '/browsers/checkout%20%2F%20europe/computer',
    options: { body: { actions }, headers: { 'Idempotency-Key': 'click-once' } } }]);
});

test('generated commands preserve named selectors, explicit JSON and the retry key', async () => {
  const calls: ApiCall[] = [];
  await command(calls).parseAsync(['browsers', 'create', '--body', '{"name":"checkout","location":"auto"}',
    '--idempotency-key', 'retry-one'], { from: 'user' });
  await command(calls).parseAsync(['browsers', 'get', 'checkout / europe', '--wait', '55'], { from: 'user' });
  assertApiCalls(calls, [
    { method: 'post', path: '/browsers', options: { body: { name: 'checkout', location: 'auto' },
      headers: { 'Idempotency-Key': 'retry-one' } } },
    { method: 'get', path: '/browsers/checkout%20%2F%20europe', options: { query: { wait: 55 } } },
  ]);
});

test('schema validation rejects undeclared headers, body typos and invalid bounded waits before auth or requests', async () => {
  const calls: ApiCall[] = [];
  for (const args of [
    ['browsers', 'create', '--body', '{"locaton":"auto"}'],
    ['browsers', 'get', 'br_1', '--wait', '56'],
    ['browsers', 'create', '--headers', '{"Authorization":"steal"}'],
    ['browsers', 'computer', 'br_1', '--body', '{"actions":[{"type":"click","x":1}]}'],
  ]) await assert.rejects(command(calls).parseAsync(args, { from: 'user' }), /Invalid input/);
  assert.equal(calls.length, 0);
});

test('multipart CLI transport uploads real file bytes without a JSON body', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bctrl-cli-upload-'));
  try {
    const filename = path.join(directory, 'extension.crx');
    await writeFile(filename, Buffer.from([0, 1, 255]));
    const calls: ApiCall[] = [];
    await command(calls).parseAsync(['files', 'create', '--file', filename,
      '--fields', '{"name":"testing"}'], { from: 'user' });
    assert.equal(calls[0]?.method, 'post');
    assert.equal(calls[0]?.path, '/files');
    const form = (calls[0]?.options as { rawBody: FormData }).rawBody;
    const blob = form.get('file') as File;
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), await readFile(filename));
    assert.equal(form.get('name'), 'testing');
    assert.equal(blob.name, 'extension.crx');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('stream operation selects the authenticated stream transport', async () => {
  const calls: ApiCall[] = [];
  await command(calls).parseAsync(['browsers', 'processes', 'streamOutput', 'br_1', 'proc_1', '--cursor', 'c1'], { from: 'user' });
  assertApiCalls(calls, [{ method: 'streamText', path: '/browsers/br_1/processes/proc_1/output/stream', options: {
    query: { cursor: 'c1' }, signal: (calls[0].options as { signal: AbortSignal }).signal,
  } }]);
});

test('organization spending cap keeps an explicit zero or null limit', async () => {
  const calls: ApiCall[] = [];
  await command(calls).parseAsync(['organization', 'update', '--body', '{"spendingCap":"0"}'], { from: 'user' });
  await command(calls).parseAsync(['organization', 'update', '--body', '{"spendingCap":null}'], { from: 'user' });
  assertApiCalls(calls, [
    { method: 'patch', path: '/organization', options: { body: { spendingCap: '0' } } },
    { method: 'patch', path: '/organization', options: { body: { spendingCap: null } } },
  ]);
});

test('generated webhook commands send Event subscriptions', async () => {
  const calls: ApiCall[] = [];
  const events = ['task.waiting'];
  await command(calls).parseAsync(['webhooks', 'create', '--body', JSON.stringify({ url: 'https://example.test/events', events })], { from: 'user' });
  await command(calls).parseAsync(['webhooks', 'update', 'wh_fixture', '--body', JSON.stringify({ events })], { from: 'user' });
  assertApiCalls(calls, [{ method: 'post', path: '/webhooks', options: { body: { url: 'https://example.test/events', events } } },
    { method: 'patch', path: '/webhooks/wh_fixture', options: { body: { events } } }]);
});
