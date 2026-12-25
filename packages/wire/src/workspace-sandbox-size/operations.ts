import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { WORKSPACES_PATH } from "../tasks/paths.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import {
  WORKSPACE_SANDBOX_SIZE_QUERY,
  workspaceSandboxSizeAnswerSchema,
  workspaceSandboxSizePutRequestSchema,
} from "./workspace-sandbox-size-wire.js";

const SANDBOX_SIZE_PATH = `${WORKSPACES_PATH}/sandbox-size` as const;

const PUT_BODY_BYTES = 2_048;

const workspaceSandboxSizeQuerySchema = EffectSchema.Struct({
  [WORKSPACE_SANDBOX_SIZE_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const workspaceSandboxSizeOperations = [
  query({
    name: "workspaceSandboxSize.read",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: SANDBOX_SIZE_PATH,
    input: workspaceSandboxSizeQuerySchema,
    output: workspaceSandboxSizeAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "workspaceSandboxSize.put",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: SANDBOX_SIZE_PATH,
    input: exactInput(workspaceSandboxSizePutRequestSchema),
    output: workspaceSandboxSizeAnswerSchema,
    bodyCapBytes: PUT_BODY_BYTES,
    refuses: [
      HOSTED_API_ERROR.NOT_FOUND,
      HOSTED_API_ERROR.NOT_PERMITTED,
      HOSTED_API_ERROR.SANDBOX_SIZE_FIXED,
    ],
  }),
] as const;
