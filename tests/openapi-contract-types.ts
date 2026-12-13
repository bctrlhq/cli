import type {
  CliOperationId,
  CliOperationJsonBody,
  CliOperationPathParams,
  CliOperationQuery,
} from '../src/openapi.js';
import type { CLI_OPENAPI_ROUTES } from '../src/generated/openapi-routes.js';
import type { operations as OpenApiOperations } from '../src/generated/openapi-types.js';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

type OpenApiQuery<OperationId extends keyof OpenApiOperations> =
  OpenApiOperations[OperationId] extends { parameters: { query?: infer Query } }
    ? NonNullable<Query>
    : never;

type OpenApiPathParams<OperationId extends keyof OpenApiOperations> =
  OpenApiOperations[OperationId] extends { parameters: { path?: infer PathParams } }
    ? NonNullable<PathParams>
    : never;

type OpenApiJsonBody<OperationId extends keyof OpenApiOperations> =
  OpenApiOperations[OperationId] extends { requestBody?: infer RequestBody }
    ? NonNullable<RequestBody> extends { content: { 'application/json': infer Body } }
      ? Body
      : never
    : never;

type CliOpenApiContractPairs = [
  Assert<Equal<CliOperationId, keyof typeof CLI_OPENAPI_ROUTES & keyof OpenApiOperations>>,
  Assert<Equal<CliOperationQuery<'subaccounts.list'>, OpenApiQuery<'subaccounts.list'>>>,
  Assert<Equal<CliOperationPathParams<'subaccounts.get'>, OpenApiPathParams<'subaccounts.get'>>>,
  Assert<Equal<CliOperationJsonBody<'subaccounts.create'>, OpenApiJsonBody<'subaccounts.create'>>>,
  Assert<Equal<CliOperationJsonBody<'subaccounts.update'>, OpenApiJsonBody<'subaccounts.update'>>>,
  Assert<Equal<CliOperationQuery<'browsers.list'>, OpenApiQuery<'browsers.list'>>>,
  Assert<Equal<CliOperationPathParams<'browsers.get'>, OpenApiPathParams<'browsers.get'>>>,
  Assert<Equal<CliOperationJsonBody<'browsers.create'>, OpenApiJsonBody<'browsers.create'>>>,
  Assert<Equal<CliOperationJsonBody<'browsers.update'>, OpenApiJsonBody<'browsers.update'>>>,
  Assert<
    Equal<
      CliOperationJsonBody<'tasks.create'>,
      OpenApiJsonBody<'tasks.create'>
    >
  >,
  Assert<Equal<CliOperationPathParams<'sandboxes.get'>, OpenApiPathParams<'sandboxes.get'>>>,
];

export type _CliOpenApiContractPairs = CliOpenApiContractPairs;
