import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import {
  call,
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
} from "../operation/operation.js";
import {
  INTEGRATION_QUERY,
  integrationAccountAnswerSchema,
  integrationConnectAnswerSchema,
  integrationRenameRequestSchema,
  integrationStatusAnswerSchema,
  integrationStatusesReadSchema,
  integrationToolsAnswerSchema,
} from "./integrations-wire.js";
import { INTEGRATIONS_PATH } from "./paths.js";

const RENAME_BODY_BYTES = 2_048;

const PROVIDER_PATH = `${INTEGRATIONS_PATH.ALL}/{provider}` as const;

const providerParams = EffectSchema.Struct({ provider: EffectSchema.String });

const accountQuery = EffectSchema.StructWithRest(
  EffectSchema.Struct({
    [INTEGRATION_QUERY.CONNECTION]: EffectSchema.optionalKey(EffectSchema.String),
    [INTEGRATION_QUERY.ADD]: EffectSchema.optionalKey(EffectSchema.String),
    [INTEGRATION_QUERY.WORKSPACE]: EffectSchema.optionalKey(EffectSchema.String),
  }),
  [EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown)],
);

const accountInput = EffectSchema.Struct({
  params: providerParams,
  query: EffectSchema.optionalKey(accountQuery),
});

const toolsInput = EffectSchema.Struct({
  provider: EffectSchema.String,
  [INTEGRATION_QUERY.CONNECTION]: EffectSchema.optionalKey(EffectSchema.String),
  [INTEGRATION_QUERY.WORKSPACE]: EffectSchema.optionalKey(EffectSchema.String),
});

const workspaceInput = EffectSchema.UndefinedOr(
  EffectSchema.Struct({
    [INTEGRATION_QUERY.WORKSPACE]: EffectSchema.optionalKey(EffectSchema.String),
  }),
);

const renameInput = EffectSchema.Struct({
  params: providerParams,
  query: EffectSchema.optionalKey(accountQuery),
  headers: EffectSchema.optionalKey(EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown)),
  body: integrationRenameRequestSchema,
});

const SINCE = 36;

export const integrationOperations = [
  query({
    name: "integrations.statuses",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: INTEGRATIONS_PATH.ALL,
    input: workspaceInput,
    output: integrationStatusesReadSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "integrations.settle",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: INTEGRATIONS_PATH.SETTLE,
    input: workspaceInput,
    output: integrationStatusesReadSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  query({
    name: "integrations.github",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: INTEGRATIONS_PATH.GITHUB,
    output: integrationStatusAnswerSchema,
  }),
  mutation({
    name: "integrations.connect",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${PROVIDER_PATH}/connect`,
    input: accountInput,
    output: integrationConnectAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  call({
    name: "integrations.tools",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: `${PROVIDER_PATH}/tools`,
    input: toolsInput,
    output: integrationToolsAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "integrations.cancel",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${PROVIDER_PATH}/cancel`,
    input: accountInput,
    output: integrationStatusAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "integrations.disconnect",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${PROVIDER_PATH}/disconnect`,
    input: accountInput,
    output: integrationStatusAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "integrations.rename",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${PROVIDER_PATH}/rename`,
    input: exactInput(renameInput),
    output: integrationAccountAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: RENAME_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
] as const;
