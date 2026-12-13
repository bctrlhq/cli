import assert from 'node:assert/strict';
import type { ApiCall } from './factory.js';

// The Go contract has no version or scope headers: a request carries only
// what the caller set.
export function assertApiCalls(actual: ApiCall[], expected: ApiCall[]): void {
  assert.deepEqual(actual, expected);
}
