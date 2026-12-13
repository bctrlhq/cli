import { assertApiCalls } from './helpers/api-assertions.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRootCommand } from '../src/root.js';
import { createMemoryIO } from './helpers/io.js';
import { createMockApiClient, createTestFactory, type ApiCall } from './helpers/factory.js';

const SESSION = 'ses_u1234567890123456789012';
const VIEW_URL = 'https://view.bctrl.ai/v/view_u1#token=secret-fragment';

function openSetup(created: unknown, view: unknown = { id: 'view_u1', url: VIEW_URL }) {
  const calls: ApiCall[] = [];
  const io = createMemoryIO();
  const opened: string[] = [];
  const client = createMockApiClient(calls, created);
  client.post = async <T>(url: string, options?: unknown): Promise<T> => {
    calls.push({ method: 'post', path: url, options });
    if (url === '/views') {
      if (view instanceof Error) throw view;
      return view as T;
    }
    return created as T;
  };
  const factory = { ...createTestFactory({ io, apiClient: client }), openUrl: async (url: string) => { opened.push(url); } };
  const run = () => createRootCommand(factory).parseAsync(['browsers', 'create', '--location', 'auto', '--open'], { from: 'user' });
  return { calls, io, opened, run };
}

for (const action of ['started', 'joined'] as const) {
  test(`create --open opens a read-only View of the ${action} Session, keeping the link fragment`, async () => {
    const { calls, io, opened, run } = openSetup({ id: 'br_created', status: 'running', sessionId: SESSION, sessionAction: action });
    await run();
    // Only the create and one View: no polling by Browser ID, no takeover.
    assertApiCalls(calls, [
      { method: 'post', path: '/browsers', options: { body: { location: 'auto' } } },
      { method: 'post', path: '/views', options: { body: { sessionId: SESSION } } },
    ]);
    assert.deepEqual(opened, [VIEW_URL]);
    assert.match(io.stderr(), new RegExp(`read-only View of Session ${SESSION} \\(${action}\\) of Browser br_created`));
  });
}

test('create --open issues no link when the response names no acquired Session', async () => {
  for (const created of [
    { id: 'br_created', status: 'failed', sessionId: null },
    // A Session without sessionAction is not proven to be this create's: it
    // may be a replacement start, so it is never adopted.
    { id: 'br_created', status: 'running', sessionId: SESSION },
  ]) {
    const { calls, opened, run } = openSetup(created);
    await assert.rejects(run(), (error: Error) => {
      assert.match(error.message, /Browser br_created was created, but the response names no Session it acquired/);
      return true;
    });
    assert.deepEqual(calls.map((call) => call.path), ['/browsers']);
    assert.deepEqual(opened, []);
  }
});

test('create --open reports a refused View with the Browser and Session, and opens nothing', async () => {
  const { calls, opened, run } = openSetup(
    { id: 'br_created', status: 'running', sessionId: SESSION, sessionAction: 'started' },
    new Error('session_ended: the Session has ended'),
  );
  await assert.rejects(run(), (error: Error) => {
    assert.match(error.message, new RegExp(`Browser br_created \\(Session ${SESSION}, started\\): the View link was not issued: session_ended`));
    return true;
  });
  assert.deepEqual(calls.map((call) => call.path), ['/browsers', '/views']);
  assert.deepEqual(opened, []);
});

test('create --open refuses a View response without a link', async () => {
  const { opened, run } = openSetup({ id: 'br_created', status: 'running', sessionId: SESSION, sessionAction: 'started' }, { id: 'view_u1', url: null });
  await assert.rejects(run(), /carried no link/);
  assert.deepEqual(opened, []);
});

test('MCP installers preserve other servers and use the target HTTP configuration', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bctrl-mcp-install-'));
  try {
    for (const target of ['claude-code', 'cursor', 'vscode']) {
      const file = path.join(directory, `${target}.json`);
      const key = target === 'vscode' ? 'servers' : 'mcpServers';
      await writeFile(file, JSON.stringify({ custom: true, [key]: { other: { command: 'keep' } } }));
      const factory = createTestFactory({ io: createMemoryIO() });
      factory.config = async () => { throw new Error('Explicit URL must not read credentials'); };
      await createRootCommand(factory).parseAsync(['mcp', 'install', '--target', target, '--config', file,
        '--url', 'https://api.example/mcp'], { from: 'user' });
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      assert.equal(parsed.custom, true);
      assert.deepEqual(parsed[key].other, { command: 'keep' });
      assert.deepEqual(parsed[key].bctrl, { ...(target !== 'cursor' ? { type: 'http' } : {}), url: 'https://api.example/mcp' });
      assert.ok(!JSON.stringify(parsed).includes('test-key'));
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('MCP installer protects conflicting entries and unreadable configuration', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bctrl-mcp-preserve-'));
  try {
    const file = path.join(directory, 'config.json');
    const args = ['mcp', 'install', '--target', 'cursor', '--config', file];
    const original = '{"mcpServers":{"bctrl":{"url":"https://old.example/mcp"}}}';
    await writeFile(file, original);
    const factory = createTestFactory({ io: createMemoryIO() });
    await assert.rejects(createRootCommand(factory).parseAsync(args, { from: 'user' }), /already configured/);
    assert.equal(await readFile(file, 'utf8'), original);
    await createRootCommand(factory).parseAsync([...args, '--force'], { from: 'user' });
    assert.equal(JSON.parse(await readFile(file, 'utf8')).mcpServers.bctrl.url, 'https://api.bctrl.ai/mcp');
    await writeFile(file, 'invalid');
    await assert.rejects(createRootCommand(factory).parseAsync(args, { from: 'user' }), /as JSON/);
    assert.equal(await readFile(file, 'utf8'), 'invalid');
  } finally { await rm(directory, { recursive: true, force: true }); }
});
