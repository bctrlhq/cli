import commands from '../../generated/commands.json' with { type: 'json' };
import type { CliOperationId } from '../../openapi.js';
import type { HttpMethod, RequestOptions } from '../../api/client.js';

type RequestQuery = NonNullable<RequestOptions['query']>;
import { CLI_OPENAPI_ROUTES } from '../../generated/openapi-routes.js';

export type Schema = {
  type?: string | string[];
  properties?: Record<string, Schema>;
  required?: string[];
  [key: string]: unknown;
};

export type ApiOperation = {
  operationId: CliOperationId;
  method: HttpMethod;
  description: string;
  cli: { command: string; positionalArgs: string[] };
  mcp: { destructiveHint: boolean };
  stream: boolean;
  requestContentTypes: string[];
  responseContentTypes: string[];
  inputSchema: Schema;
};

export const API_OPERATIONS = commands as unknown as ApiOperation[];

export function multipartOperation(operation: ApiOperation): boolean {
  return operation.requestContentTypes.includes('multipart/form-data');
}

/** An operation whose request body is the raw bytes of one file. */
export function binaryUploadOperation(operation: ApiOperation): boolean {
  return operation.requestContentTypes.includes('application/octet-stream');
}

/**
 * The query as the API reads it: an array the contract declares
 * explode: false is one comma-separated value; other arrays repeat their key.
 */
export function formQuery(operationId: CliOperationId, query: object): RequestQuery {
  const route = CLI_OPENAPI_ROUTES[operationId] as { commaQuery?: readonly string[] };
  const out = { ...query } as RequestQuery;
  for (const name of route.commaQuery ?? []) {
    const value = out[name];
    if (Array.isArray(value)) out[name] = value.map(String).join(',');
  }
  return out;
}

export function operationPath(operation: ApiOperation, input: Record<string, unknown>): string {
  const route = CLI_OPENAPI_ROUTES[operation.operationId];
  return route.path.replace(/\{([^}]+)\}/g, (_match, key: string) => encodeURIComponent(String(input[key])));
}
