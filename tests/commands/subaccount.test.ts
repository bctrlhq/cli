import { assertApiCalls } from '../helpers/api-assertions.js';
import { test } from 'node:test';
import { createRootCommand } from '../../src/root.js';
import { createMockApiClient, createTestFactory, type ApiCall } from '../helpers/factory.js';
import { createMemoryIO } from '../helpers/io.js';

function run(calls: ApiCall[], args: string[], response: unknown = { ok: true }) {
  const command = createRootCommand(createTestFactory({ io: createMemoryIO(), apiClient: createMockApiClient(calls, response) }));
  return command.parseAsync(args, { from: 'user' });
}

test('subaccount list sends documented query parameters', async () => {
  const calls: ApiCall[] = [];
  await run(calls, ['subaccounts', 'list', '--limit', '5', '--cursor', 'next', '--status', 'active'], { data: [] });
  assertApiCalls(calls, [{ method: 'get', path: '/subaccounts', options: { query: { limit: 5, cursor: 'next', status: 'active' } } }]);
});

test('subaccount get, create and update use their routes and bodies', async () => {
  const calls: ApiCall[] = [];
  await run(calls, ['subaccounts', 'get', 'sub_test']);
  await run(calls, ['subaccounts', 'create', '--name', 'Checkout', '--idempotency-key', 'sub-1']);
  await run(calls, ['subaccounts', 'update', 'sub_test', '--body', '{"spendingCap":null}']);
  assertApiCalls(calls, [
    { method: 'get', path: '/subaccounts/sub_test', options: {} },
    { method: 'post', path: '/subaccounts', options: { body: { name: 'Checkout' }, headers: { 'Idempotency-Key': 'sub-1' } } },
    { method: 'patch', path: '/subaccounts/sub_test', options: { body: { spendingCap: null } } },
  ]);
});
