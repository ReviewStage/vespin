import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { WORKSPACES_PATH } from "../tasks/paths.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import {
  WORKSPACE_SANDBOX_SETUP_BOUNDS,
  WORKSPACE_SANDBOX_SETUP_QUERY,
  workspaceInstallScriptPutRequestSchema,
  workspaceRepositorySetupPutRequestSchema,
  workspaceRunActionEditAnswerSchema,
  workspaceRunActionEditRequestSchema,
  workspaceRunActionsPutRequestSchema,
  workspaceSandboxSetupAnswerSchema,
} from "./workspace-sandbox-setup-wire.js";

const SANDBOX_SETUP_PATH = `${WORKSPACES_PATH}/sandbox-setup` as const;

const PUT_BODY_BYTES = WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_SCRIPT_CHARS * 6 + 4_096;

const RUN_ACTION_EDIT_BODY_BYTES =
  (WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_LABEL_CHARS +
    WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_COMMAND_CHARS) *
    6 +
  4_096;

const RUN_ACTIONS_BODY_BYTES =
  WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS *
    (WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_LABEL_CHARS +
      WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_COMMAND_CHARS) *
    6 +
  16_384;

const workspaceSandboxSetupQuerySchema = EffectSchema.Struct({
  [WORKSPACE_SANDBOX_SETUP_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const workspaceSandboxSetupOperations = [
  query({
    name: "workspaceSandboxSetup.read",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: SANDBOX_SETUP_PATH,
    input: workspaceSandboxSetupQuerySchema,
    output: workspaceSandboxSetupAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "workspaceSandboxSetup.putInstall",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${SANDBOX_SETUP_PATH}/install`,
    input: exactInput(workspaceInstallScriptPutRequestSchema),
    output: workspaceSandboxSetupAnswerSchema,
    bodyCapBytes: PUT_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaceSandboxSetup.putRepository",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${SANDBOX_SETUP_PATH}/repository`,
    input: exactInput(workspaceRepositorySetupPutRequestSchema),
    output: workspaceSandboxSetupAnswerSchema,
    bodyCapBytes: PUT_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaceSandboxSetup.putRunActions",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: `${SANDBOX_SETUP_PATH}/run-actions`,
    input: exactInput(workspaceRunActionsPutRequestSchema),
    output: workspaceSandboxSetupAnswerSchema,
    bodyCapBytes: RUN_ACTIONS_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaceSandboxSetup.editRunAction",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PATCH,
    path: `${SANDBOX_SETUP_PATH}/run-action`,
    input: exactInput(workspaceRunActionEditRequestSchema),
    output: workspaceRunActionEditAnswerSchema,
    bodyCapBytes: RUN_ACTION_EDIT_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
] as const;
