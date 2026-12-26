import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import { WORKSPACE_LINEAR_PATH } from "./paths.js";
import {
  WORKSPACE_LINEAR_QUERY,
  workspaceLinearAnswerSchema,
  workspaceLinearDisconnectRequestSchema,
  workspaceLinearInstallAnswerSchema,
  workspaceLinearRequestSchema,
} from "./workspace-linear-wire.js";

const BODY_BYTES = 2_048;

const workspaceLinearQuerySchema = EffectSchema.Struct({
  [WORKSPACE_LINEAR_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const workspaceLinearOperations = [
  mutation({
    name: "workspaceLinear.install",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_LINEAR_PATH.INSTALL,
    input: exactInput(workspaceLinearRequestSchema),
    output: workspaceLinearInstallAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  query({
    name: "workspaceLinear.installations",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: WORKSPACE_LINEAR_PATH.INSTALLATIONS,
    input: workspaceLinearQuerySchema,
    output: workspaceLinearAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
  }),
  mutation({
    name: "workspaceLinear.disconnect",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: WORKSPACE_LINEAR_PATH.DISCONNECT,
    input: exactInput(workspaceLinearDisconnectRequestSchema),
    output: workspaceLinearAnswerSchema,
    bodyCapBytes: BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
] as const;
