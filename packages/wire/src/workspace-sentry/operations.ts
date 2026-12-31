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
      memberTool: {
        name: "list_sentry_installations",
        description:
          "List the Sentry organizations a workspace the member belongs to has linked through Vespin's Sentry integration, as Settings › Integrations › Sentry shows them: whether this deployment offers the integration, and each installation by its id and the organization it is on, where known. Linking one takes the member's browser, in the app.",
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
      memberTool: {
        name: "disconnect_sentry",
        description:
          "Disconnect one of a workspace's Sentry installations, by its id, as its Disconnect in Settings › Integrations › Sentry does: its issues and alerts start no automation of the workspace from then on, though the integration stays installed on the Sentry organization until it is uninstalled there. Only an owner or an admin of the workspace may.",
      },
    },
  }),
] as const;
