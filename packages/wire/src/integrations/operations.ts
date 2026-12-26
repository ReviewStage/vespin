import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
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
    expose: {
      cli: {
        command: ["integrations", "list"],
        description: "List your integrations' accounts, each by its connection name",
        flagByInput: {},
      },
    },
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
    expose: {
      cli: {
        command: ["integrations", "connect"],
        description: "Begin connecting an integration: prints the link to sign in at",
        flagByInput: {
          "params.provider": {
            name: "provider",
            description: "The provider to sign in to, such as notion or linear",
          },
          "query.connection": {
            name: "account",
            description: "An account you hold, by its connection name, to sign it in again",
          },
        },
      },
    },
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
    expose: {
      cli: {
        command: ["integrations", "tools"],
        description: "List the tools one of your integration accounts offers your agents",
        flagByInput: {
          provider: CLI_INPUT.PROVIDER,
          connection: CLI_INPUT.CONNECTION,
        },
      },
    },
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
    expose: {
      cli: {
        command: ["integrations", "disconnect"],
        description: "Disconnect one of your integration accounts and revoke its grant",
        flagByInput: {
          "params.provider": CLI_INPUT.PROVIDER,
          "query.connection": CLI_INPUT.CONNECTION,
        },
      },
    },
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
    expose: {
      cli: {
        command: ["integrations", "rename"],
        description: "Rename one of your integration accounts",
        flagByInput: {
          "params.provider": CLI_INPUT.PROVIDER,
          "query.connection": CLI_INPUT.CONNECTION,
          "body.label": { name: "label", description: "What you call the account" },
        },
      },
    },
  }),
] as const;
