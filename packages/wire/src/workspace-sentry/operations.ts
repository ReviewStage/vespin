import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { WORKSPACE_SENTRY_PATH } from "./paths.js";
import {
  WORKSPACE_SENTRY_QUERY,
  workspaceSentryAnswerSchema,
  workspaceSentryDisconnectRequestSchema,
  workspaceSentryInstallAnswerSchema,
  workspaceSentryRequestSchema,
} from "./workspace-sentry-wire.js";

const BODY_BYTES = 2_048;

const workspaceSentryQuerySchema = EffectSchema.Struct({
  [WORKSPACE_SENTRY_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const workspaceSentryOperations = [
  mutation({
    name: "workspaceSentry.install",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_SENTRY_PATH.INSTALL,
    input: exactInput(workspaceSentryRequestSchema),
    output: workspaceSentryInstallAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  query({
    name: "workspaceSentry.installations",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKSPACE_SENTRY_PATH.INSTALLATIONS,
    input: workspaceSentryQuerySchema,
    output: workspaceSentryAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["sentry", "list"],
        description: "List the Sentry organizations linked to the workspace",
        flagByInput: {},
      },
    },
  }),
  mutation({
    name: "workspaceSentry.disconnect",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_SENTRY_PATH.DISCONNECT,
    input: exactInput(workspaceSentryDisconnectRequestSchema),
    output: workspaceSentryAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      cli: {
        command: ["sentry", "disconnect"],
        description: "Disconnect one of the workspace's Sentry installations",
        flagByInput: {
          installationId: {
            name: "installation",
            description: "The installation, by its id as list prints it",
          },
        },
      },
    },
  }),
] as const;
