import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRootCommand } from '../../src/root.js';
import { API_OPERATIONS } from '../../src/commands/shared/catalog.js';
import { validateRequest } from '../../src/commands/shared/request-input.js';
import { CLI_OPENAPI_ROUTES } from '../../src/generated/openapi-routes.js';
import { createMockApiClient, createTestFactory, type ApiCall } from '../helpers/factory.js';
import { createMemoryIO } from '../helpers/io.js';
import type { Command } from 'commander';

function setup(input = '', response: unknown = { ok: true }) {
  const calls: ApiCall[] = [];
  const io = createMemoryIO(input);
  const client = createMockApiClient(calls, response);
  const root = createRootCommand(createTestFactory({ io, apiClient: client }));
  const configure = (command: Command): void => {
    command.exitOverride().configureOutput({ writeErr: () => undefined, writeOut: () => undefined });
    command.commands.forEach(configure);
  };
  configure(root);
  return { root, io, calls };
}
test('every public operation is callable and explains its inputs without loading auth', () => {
  const { root } = setup();
  assert.equal(API_OPERATIONS.length, Object.keys(CLI_OPENAPI_ROUTES).length);
  assert.deepEqual(API_OPERATIONS.map((o) => o.operationId).sort(), Object.keys(CLI_OPENAPI_ROUTES).sort());
  for (const operation of API_OPERATIONS) {
    let command = root;
    for (const part of operation.cli.command.split(' ')) {
      const child = command.commands.find((c) => c.name() === part);
      assert.ok(child, operation.cli.command);
      command = child;
    }
    let help = '';
    command.configureOutput({ writeOut: (value) => { help += value; } });
    command.outputHelp();
    assert.match(help, /Purpose:/, operation.operationId);
    // Compile every production JSON Schema and reject an undeclared header.
    assert.throws(() => validateRequest(operation, { headers: { Authorization: 'injected' } }), /Invalid input/);
  }
});

test('lists send pagination and the subaccount filter as query, and project JSON fields', async () => {
  const { root, calls, io } = setup('', { data: [{ id: 'br_test', name: 'test' }] });
  await root.parseAsync(['browsers', 'list', '--limit', '5', '--cursor', 'next', '--subaccount-id', 'sub_test', '--json', 'id'], { from: 'user' });
  assert.deepEqual(calls, [{ method: 'get', path: '/browsers', options: {
    query: { limit: 5, cursor: 'next', subaccountId: 'sub_test' },
  } }]);
  assert.deepEqual(JSON.parse(io.stdout()).data, [{ id: 'br_test' }]);
});

test('browser create injects no server defaults and carries wait and the retry key', async () => {
  const { root, calls } = setup();
  await root.parseAsync(['browsers', 'create', '--body', '{}', '--wait', '30', '--idempotency-key', 'create-1'], { from: 'user' });
  assert.deepEqual(calls, [{ method: 'post', path: '/browsers', options: {
    query: { wait: 30 }, body: {}, headers: { 'Idempotency-Key': 'create-1' },
  } }]);
});

test('path arguments are encoded and file writes send raw bytes with PUT', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bctrl-cli-write-'));
  try {
    const file = join(directory, 'bytes.bin');
    const bytes = new Uint8Array([0, 255, 1, 254]);
    await writeFile(file, bytes);
    const { root, calls } = setup();
    await root.parseAsync(['browsers', 'fs', 'write', 'browser/name', '--path', '/tmp/a b.bin', '--file', file], { from: 'user' });
    assert.equal(calls[0].method, 'put');
    assert.equal(calls[0].path, '/browsers/browser%2Fname/fs/content');
    const options = calls[0].options as { query: Record<string, unknown>; rawBody: Uint8Array };
    assert.deepEqual(options.query, { path: '/tmp/a b.bin' });
    assert.deepEqual(new Uint8Array(options.rawBody), bytes);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('tasks accept structured input and read request bodies from the injected stdin', async () => {
  const body = { agentId: 'agt_u1234567890123456789012', input: 'Summarize' };
  const { root, calls } = setup(JSON.stringify(body));
  await root.parseAsync(['tasks', 'create', '--body', '-'], { from: 'user' });
  assert.deepEqual(calls[0].options, { body });
});

test('event streams accept a resume cursor', async () => {
  const stream = setup();
  await stream.root.parseAsync(['events', 'stream', '--last-event-id', 'ev_previous'], { from: 'user' });
  assert.equal((stream.calls[0].options as { headers: Record<string, string> }).headers['Last-Event-ID'], 'ev_previous');
});

test('invalid selectors, extra fields, item counts, and wait bounds fail before network access', async () => {
  for (const args of [
    ['browsers', 'create', '--body', '{"runtimeId":"retired"}'],
    ['browsers', 'create', '--body', '{}', '--wait', '56'],
    ['browsers', 'computer', 'browser', '--body', '{"actions":[]}'],
    ['browsers', 'fs', 'read', 'browser'],
    ['browsers', 'list', '--query', '{"bogus":true}'],
    ['me', 'get', '--query', '{"x":1}'],
  ]) {
    const { root, calls } = setup();
    await assert.rejects(root.parseAsync(args, { from: 'user' }), /Invalid input|unknown option/);
    assert.equal(calls.length, 0, args.join(' '));
  }
});

test('JSON parse errors never echo secrets', async () => {
  const { root } = setup();
  await assert.rejects(root.parseAsync(['secrets', 'create', '--body', '{TOP_SECRET'], { from: 'user' }), (error: Error) => {
    assert.match(error.message, /Invalid JSON/);
    assert.ok(!error.message.includes('TOP_SECRET'));
    return true;
  });
});

test('destructive commands require explicit confirmation before sending DELETE', async () => {
  for (const args of [['browsers', 'delete', 'browser'], ['webhooks', 'delete', 'webhook']]) {
    const missing = setup();
    await assert.rejects(missing.root.parseAsync(args, { from: 'user' }), /--yes/);
    assert.equal(missing.calls.length, 0);
    const confirmed = setup();
    await confirmed.root.parseAsync([...args, '--yes'], { from: 'user' });
    assert.equal(confirmed.calls[0].method, 'delete');
  }
});

test('body files and multipart uploads preserve filename and exact bytes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bctrl-cli-input-'));
  try {
    await mkdir(join(directory, 'data'));
    const file = join(directory, 'data', 'bytes.bin');
    const bytes = new Uint8Array([0, 255, 1, 254]);
    await writeFile(file, bytes);
    const bodyFile = join(directory, 'body.json');
    await writeFile(bodyFile, '{"name":"test"}');
    const body = setup();
    await body.root.parseAsync(['subaccounts', 'create', '--body', `@${bodyFile}`], { from: 'user' });
    assert.deepEqual((body.calls[0].options as { body: unknown }).body, { name: 'test' });
    const { root, calls } = setup();
    await root.parseAsync(['files', 'create', '--file', file, '--fields', '{"name":"renamed.bin"}'], { from: 'user' });
    assert.equal(calls[0].method, 'post');
    const form = (calls[0].options as { rawBody: FormData }).rawBody;
    const part = form.get('file') as File;
    assert.equal(part.name, 'bytes.bin');
    assert.equal(form.get('name'), 'renamed.bin');
    assert.deepEqual(new Uint8Array(await part.arrayBuffer()), bytes);
    assert.deepEqual(new Uint8Array(await readFile(file)), bytes);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('binary reads select binary output', async () => {
  const { root, calls } = setup();
  await root.parseAsync(['browsers', 'fs', 'read', 'browser', '--path', '/tmp/a.txt'], { from: 'user' });
  assert.deepEqual(calls, [{ method: 'download', path: '/browsers/browser/fs/content', options: {
    method: 'GET', query: { path: '/tmp/a.txt' },
  } }]);
});

test('stream timeout covers connection setup and rejects invalid timeout before network access', async () => {
  const { root, calls } = setup();
  await root.parseAsync(['events', 'stream', '--timeout-ms', '1'], { from: 'user' });
  assert.equal(calls[0].method, 'streamText');
  assert.ok((calls[0].options as { signal: AbortSignal }).signal instanceof AbortSignal);
  const invalid = setup();
  await assert.rejects(invalid.root.parseAsync(['events', 'stream', '--timeout-ms', '0'], { from: 'user' }), /Invalid input/);
  assert.equal(invalid.calls.length, 0);
});
