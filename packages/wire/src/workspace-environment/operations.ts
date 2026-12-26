import { Schema as EffectSchema } from "effect";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { exactInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, query } from "../operation/operation.js";
import { WORKSPACES_PATH } from "../tasks/paths.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import {
  WORKSPACE_ENVIRONMENT_BOUNDS,
  WORKSPACE_ENVIRONMENT_QUERY,
  workspaceEnvironmentAnswerSchema,
  workspaceVariableDeleteRequestSchema,
  workspaceVariablePutRequestSchema,
  workspaceVariablesSaveRequestSchema,
} from "./workspace-environment-wire.js";

const ENVIRONMENT_PATH = `${WORKSPACES_PATH}/environment` as const;

const PUT_BODY_BYTES = WORKSPACE_ENVIRONMENT_BOUNDS.MAX_VALUE_CHARS * 6 + 4_096;

export const VARIABLES_SAVE_BODY_BYTES = 4 * 1024 * 1024;

const DELETE_BODY_BYTES = 2_048;

const workspaceEnvironmentQuerySchema = EffectSchema.Struct({
  [WORKSPACE_ENVIRONMENT_QUERY.WORKSPACE_ID]: workspaceIdSchema,
});

const SINCE = 36;

export const workspaceEnvironmentOperations = [
  query({
    name: "workspaceEnvironment.list",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: ENVIRONMENT_PATH,
    input: workspaceEnvironmentQuerySchema,
    output: workspaceEnvironmentAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      memberTool: {
        name: "list_environment_variables",
        description:
          "List the environment variables of a workspace the member belongs to, which every cloud agent its members start is handed, as Settings › Cloud environment lists them: each by its name with when it was last set, in epoch milliseconds, in name order. A value is never shown, here or anywhere, once it is set.",
      },
    },
  }),
  mutation({
    name: "workspaceEnvironment.put",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.PUT,
    path: ENVIRONMENT_PATH,
    input: exactInput(workspaceVariablePutRequestSchema),
    output: workspaceEnvironmentAnswerSchema,
    bodyCapBytes: PUT_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      memberTool: {
        name: "set_environment_variable",
        description:
          "Set one environment variable of a workspace the member owns or administers, as Settings › Cloud environment's Add or Replace value would: every cloud agent its members start from then on is handed it, and one of the same name has its value replaced. The value is sealed the moment it arrives and is never shown again, to you, the member, or anyone, so set only a value the member gave you for this.",
      },
    },
  }),
  mutation({
    name: "workspaceEnvironment.save",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${ENVIRONMENT_PATH}/save`,
    input: exactInput(workspaceVariablesSaveRequestSchema),
    output: workspaceEnvironmentAnswerSchema,
    bodyCapBytes: VARIABLES_SAVE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
  }),
  mutation({
    name: "workspaceEnvironment.delete",
    scope: OPERATION_SCOPE.WORKSPACE,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: `${ENVIRONMENT_PATH}/delete`,
    input: exactInput(workspaceVariableDeleteRequestSchema),
    output: workspaceEnvironmentAnswerSchema,
    bodyCapBytes: DELETE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND, HOSTED_API_ERROR.NOT_PERMITTED],
    expose: {
      memberTool: {
        name: "delete_environment_variable",
        description:
          "Delete one environment variable of a workspace the member owns or administers, by its name as list_environment_variables answered it, as Settings › Cloud environment's Delete would: its value is gone for good, and no cloud agent started from then on is handed it. Delete one only when the member asks for it.",
      },
    },
  }),
] as const;
