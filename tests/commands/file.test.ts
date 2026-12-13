import { assertApiCalls } from '../helpers/api-assertions.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRootCommand } from '../../src/root.js';
import { createMockApiClient, createTestFactory, type ApiCall } from '../helpers/factory.js';
import { createMemoryIO } from '../helpers/io.js';

test('file list maps filters to the query', async () => {
  const calls: ApiCall[] = [];
  const io = createMemoryIO();
  const command = createRootCommand(
    createTestFactory({
      io,
      apiClient: createMockApiClient(calls, { data: [] }),
    })
  );

  await command.parseAsync(['files', 'list', '--session-id', 'ses_test', '--prefix', 'runs/', '--limit', '10'], {
    from: 'user',
  });

  assertApiCalls(calls, [
    {
      method: 'get',
      path: '/files',
      options: {
        query: {
          sessionId: 'ses_test',
          prefix: 'runs/',
          limit: 10,
        },
      },
    },
  ]);
});
