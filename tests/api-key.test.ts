import assert from 'node:assert/strict';
import test from 'node:test';
import { createRootCommand } from '../src/root.js';
import type { Factory } from '../src/factory.js';
import { createMemoryIO } from './helpers/io.js';

test('apiKeys create sends the name and permissions, and list filters by name', async () => {
  const requests: unknown[] = [];
  const client = {
    post: async (path: string, options: unknown) => { requests.push({ path, options }); return {}; },
    get: async (path: string, options: unknown) => { requests.push({ path, options }); return { data: [], nextCursor: null }; },
  };
  const factory = { version: 'test', io: createMemoryIO(), apiClient: async () => client } as unknown as Factory;
  await createRootCommand(factory).parseAsync(['apiKeys', 'create', '--name', 'Invoice bot', '--permissions', '["browsers.read"]'], { from: 'user' });
  await createRootCommand(factory).parseAsync(['apiKeys', 'list', '--name', 'Invoice bot'], { from: 'user' });
  const [created, listed] = requests as Array<{ path: string; options: { body?: unknown; query?: Record<string, unknown> } }>;
  assert.equal(created!.path, '/api-keys');
  assert.deepEqual(JSON.parse(JSON.stringify(created!.options.body)), { name: 'Invoice bot', permissions: ['browsers.read'] });
  assert.equal(listed!.path, '/api-keys');
  assert.equal(listed!.options.query?.name, 'Invoice bot');
});
