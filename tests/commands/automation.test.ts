import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRootCommand } from '../../src/root.js';
import { createMockApiClient, createTestFactory, type ApiCall } from '../helpers/factory.js';
import { createMemoryIO } from '../helpers/io.js';

function buildCommand(calls: ApiCall[]) {
  const command = createRootCommand(
    createTestFactory({
      io: createMemoryIO(),
      apiClient: createMockApiClient(calls, { data: [], nextCursor: null }),
    })
  );
  const configure = (cmd: typeof command) => {
    cmd.exitOverride();
    cmd.configureOutput({ writeErr: () => undefined, writeOut: () => undefined });
    for (const child of cmd.commands) configure(child);
  };
  configure(command);
  return command;
}

test('automation commands map to the tool call, task, conversation and event routes', async () => {
  const calls: ApiCall[] = [];
  await buildCommand(calls).parseAsync(
    ['toolCalls', 'create', '--body', '{"tool":"stagehand.act","input":{"instruction":"Continue"},"runtimeId":"br_u1234567890123456789012"}'],
    { from: 'user' }
  );
  await buildCommand(calls).parseAsync(['tasks', 'create', '--body', '{"agentId":"agt_u1234567890123456789012","input":"Complete checkout"}'], { from: 'user' });
  await buildCommand(calls).parseAsync(['tasks', 'sendMessage', 'task_1', '--text', 'Use the saved card'], { from: 'user' });
  await buildCommand(calls).parseAsync(['toolCalls', 'respond', 'tc_1', '--body', '{"approved":true}'], { from: 'user' });
  await buildCommand(calls).parseAsync(['conversations', 'update', 'conv_u1234567890123456789012', '--body', '{"title":"Checkout"}'], { from: 'user' });
  await buildCommand(calls).parseAsync(['events', 'list', '--task-id', 'task_1'], { from: 'user' });
  assert.deepEqual(calls.map(({ method, path }) => `${method} ${path}`), [
    'post /tool-calls',
    'post /tasks',
    'post /tasks/task_1/messages',
    'post /tool-calls/tc_1/respond',
    'patch /conversations/conv_u1234567890123456789012',
    'get /events',
  ]);
  const options = calls.map((call) => call.options as { headers?: Record<string, string>; body?: Record<string, unknown>; query?: Record<string, unknown> } | undefined);
  assert.equal(options[0]?.body?.runtimeId, 'br_u1234567890123456789012');
  assert.deepEqual(options[1]?.body, { agentId: 'agt_u1234567890123456789012', input: 'Complete checkout' });
  assert.deepEqual(options[2]?.body, { text: 'Use the saved card' });
  assert.deepEqual(options[3]?.body, { approved: true });
  assert.equal(options[5]?.query?.taskId, 'task_1');
});

test('async commands send bounded waits in the query', async () => {
  const calls: ApiCall[] = [];
  await buildCommand(calls).parseAsync(['browsers', 'start', 'br_1'], { from: 'user' });
  await buildCommand(calls).parseAsync(['browsers', 'get', 'br_1', '--wait', '55'], { from: 'user' });
  await buildCommand(calls).parseAsync(['toolCalls', 'get', 'tc_u1234567890123456789012', '--wait', '1'], { from: 'user' });
  await buildCommand(calls).parseAsync(['tasks', 'get', 'task_u1234567890123456789012', '--wait', '0'], { from: 'user' });
  await buildCommand(calls).parseAsync(['tasks', 'cancel', 'task_u1234567890123456789012'], { from: 'user' });
  assert.deepEqual(calls.map(({ method, path }) => `${method} ${path}`), [
    'post /browsers/br_1/start', 'get /browsers/br_1', 'get /tool-calls/tc_u1234567890123456789012',
    'get /tasks/task_u1234567890123456789012', 'post /tasks/task_u1234567890123456789012/cancel',
  ]);
  const options = calls.map((call) => call.options as { query?: { wait?: number }; body?: unknown });
  assert.deepEqual(options.slice(0, 4).map((option) => option.query?.wait), [undefined, 55, 1, 0]);
  const count = calls.length;
  for (const wait of ['-1', '56', '0.5', 'abc']) {
    await assert.rejects(buildCommand(calls).parseAsync(['browsers', 'get', 'br_1', '--wait', wait], { from: 'user' }));
  }
  assert.equal(calls.length, count);
});

test('proxy locations list sends pagination to its route', async () => {
  const calls: ApiCall[] = [];
  await buildCommand(calls).parseAsync(['proxyLocations', 'list', '--limit', '1', '--cursor', 'next'], { from: 'user' });
  assert.deepEqual(calls, [{ method: 'get', path: '/proxy-locations', options: { query: { limit: 1, cursor: 'next' } } }]);
});

test('browser commands expose the resource lifecycle and guarded stop', async () => {
  const calls: ApiCall[] = [];
  await buildCommand(calls).parseAsync(['browsers', 'list'], { from: 'user' });
  await buildCommand(calls).parseAsync(['browsers', 'create', '--body', '{"headless":true}', '--idempotency-key', 'create-1'], { from: 'user' });
  await buildCommand(calls).parseAsync(['browsers', 'get', 'name / encoded'], { from: 'user' });
  await buildCommand(calls).parseAsync(['browsers', 'update', 'br_1', '--body', '{"recording":false}'], { from: 'user' });
  await buildCommand(calls).parseAsync(['browsers', 'start', 'br_1'], { from: 'user' });
  await buildCommand(calls).parseAsync(['browsers', 'stop', 'br_1', '--discard-state', 'true', '--expected-session-id', 'ses_1', '--idempotency-key', 'stop-1'], { from: 'user' });
  await buildCommand(calls).parseAsync(['sessions', 'list', '--runtime-id', 'br_1', '--status', 'stopped'], { from: 'user' });
  await buildCommand(calls).parseAsync(['browsers', 'delete', 'br_1', '--yes'], { from: 'user' });
  assert.deepEqual(calls.map(({ method, path }) => `${method} ${path}`), [
    'get /browsers', 'post /browsers', 'get /browsers/name%20%2F%20encoded',
    'patch /browsers/br_1', 'post /browsers/br_1/start', 'post /browsers/br_1/stop',
    'get /sessions', 'delete /browsers/br_1',
  ]);
  const options = calls.map((call) => call.options as { body?: unknown; headers?: Record<string,string>; query?: unknown });
  assert.deepEqual(options[1]?.body, { headless: true });
  assert.equal(options[1]?.headers?.['Idempotency-Key'], 'create-1');
  assert.deepEqual(options[3]?.body, { recording: false });
  assert.deepEqual(options[5]?.body, { discardState: true });
  assert.deepEqual(options[5]?.query, { expectedSessionId: 'ses_1' });
  assert.equal(options[5]?.headers?.['Idempotency-Key'], 'stop-1');
  assert.deepEqual(options[6]?.query, { runtimeId: 'br_1', status: 'stopped' });
});

test('event filters the contract declares explode: false go as one comma-separated value', async () => {
  const calls: ApiCall[] = [];
  await buildCommand(calls).parseAsync(['events', 'list', '--category', '["page","agent"]', '--task-id', 'task_1'], { from: 'user' });
  const query = (calls[0]?.options as { query?: Record<string, unknown> } | undefined)?.query;
  assert.equal(query?.category, 'page,agent');
  assert.equal(query?.taskId, 'task_1');
});
