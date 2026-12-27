import { Schema as EffectSchema } from "effect";
import { AGENTS_PATH } from "../agents/paths.js";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import { CLI_INPUT } from "../operation/cli-input.js";
import { exactBodyInput } from "../operation/exact-input.js";
import { mutation, OPERATION_SCOPE, OPERATION_STRUCTURE, query } from "../operation/operation.js";
import { VARIABLES_SAVE_BODY_BYTES } from "../workspace-environment/operations.js";
import {
  workspaceEnvironmentAnswerSchema,
  workspaceVariableNameSchema,
} from "../workspace-environment/workspace-environment-wire.js";
import { agentVariablesSaveRequestSchema } from "./agent-environment-wire.js";

const ENVIRONMENT_PATH = `${AGENTS_PATH}/{id}/environment` as const;

const managerParams = EffectSchema.Struct({ id: EffectSchema.String });

const variableParams = EffectSchema.Struct({
  id: EffectSchema.String,
  name: workspaceVariableNameSchema,
});

const SINCE = 36;

export const agentEnvironmentOperations = [
  query({
    name: "agentEnvironment.list",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.GET,
    path: ENVIRONMENT_PATH,
    input: managerParams,
    output: workspaceEnvironmentAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["manager", "env"],
        description:
          "List a Manager's own environment variables by name, with when each was last set; never a value",
        flagByInput: {
          id: CLI_INPUT.MANAGER,
        },
      },
      memberTool: {
        name: "list_manager_environment_variables",
        description:
          "List the environment variables of a Manager the member can open, which it and its agents are handed: each by its name with when it was last set, in epoch milliseconds. A value is never shown here. Its Settings in the app set and delete them.",
      },
    },
  }),
  mutation({
    name: "agentEnvironment.save",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.POST,
    path: ENVIRONMENT_PATH,
    input: exactBodyInput(managerParams, agentVariablesSaveRequestSchema),
    output: workspaceEnvironmentAnswerSchema,
    inputStructure: OPERATION_STRUCTURE.DETAILED,
    bodyCapBytes: VARIABLES_SAVE_BODY_BYTES,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["manager", "env", "set"],
        description:
          "Set a variable a Manager alone is handed in its sandbox, and not where it runs directly on a device; its value is read from stdin and never shown again",
        flagByInput: {
          "params.id": CLI_INPUT.MANAGER,
        },
      },
    },
  }),
  mutation({
    name: "agentEnvironment.delete",
    scope: OPERATION_SCOPE.AGENT,
    since: SINCE,
    method: HTTP_METHOD.DELETE,
    path: `${ENVIRONMENT_PATH}/{name}`,
    input: variableParams,
    output: workspaceEnvironmentAnswerSchema,
    refuses: [HOSTED_API_ERROR.NOT_FOUND],
    expose: {
      cli: {
        command: ["manager", "env", "delete"],
        description: "Delete one of a Manager's own variables",
        flagByInput: {
          id: CLI_INPUT.MANAGER,
          name: CLI_INPUT.VARIABLE,
        },
      },
    },
  }),
] as const;
