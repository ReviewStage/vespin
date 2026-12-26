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
    expose: {
      agentTool: {
        name: "read_sandbox_setup",
        description:
          "Read your workspace's cloud setup, as Settings › Cloud environment shows it: the install script, which every new sandbox of every repository runs with sudo; each repository's setup script, which each new sandbox of it runs once after its checkout with the workspace's variables; each script with when it was saved and how it last ran; and each repository's run actions, the commands in its agents' Run menu, each with its id. Your own sandbox ran them as it was made, and /tmp/vespin-setup.log holds what they printed and how they exited.",
      },
      cli: {
        command: ["setup", "show"],
        description:
          "Print the workspace's cloud sandbox install script, each repository's setup script, and its run actions",
        flagByInput: {},
      },
      memberTool: {
        name: "read_sandbox_setup",
        description:
          "Read the cloud sandbox setup of a workspace the member belongs to, as its Settings › Cloud environment shows it: its install script, which runs once in each build of a repository's base snapshot; each repository's setup script, which runs once in each new agent sandbox of it after its checkout, each script with when it was last saved in epoch milliseconds and how it last ran where it has; and each repository's run actions, the commands a member runs in one of its agents' sandboxes from the Run menu, each with its id, label, command, icon, and whether it is the default.",
      },
    },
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
    expose: {
      agentTool: {
        name: "edit_sandbox_setup",
        description:
          "Save the workspace's install script or your repository's setup script, as an owner or an admin would in Settings › Cloud environment, for the member who started you; it is refused where they are neither. The script replaces the one that stood whole, so read it first with read_sandbox_setup; an empty script removes it. Sandboxes already running keep what they ran; each new one runs what is saved. Answers `accepted` with the setup as it then stands, or `rejected` and why.",
      },
      cli: {
        command: ["setup", "edit"],
        description:
          "Replace the workspace's install script, or a repository's setup script, from a file or stdin",
        flagByInput: {
          repository: {
            name: "repo",
            description:
              "A repository's setup script, as owner/name, rather than the install script",
          },
          script: {
            name: "file",
            description: "The whole script, from a file or - for stdin; an empty one removes it",
          },
        },
      },
      memberTool: {
        name: "edit_sandbox_setup",
        description:
          "Save one script of the cloud sandbox setup of a workspace the member is an owner or an admin of, as its Settings › Cloud environment would: the target names which, the workspace's install script or a repository's setup script, under any casing of its name. The script given replaces the one that stood whole, so read it first with read_sandbox_setup to change part of it; an empty script removes it. Sandboxes already running keep the script they ran.",
      },
    },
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
    expose: {
      agentTool: {
        name: "edit_run_action",
        description:
          "Add, change, move, or remove one of your repository's run actions, as an owner or an admin would in Settings › Cloud environment, for the member who started you; it is refused where they are neither. A run action is a command a member runs from the Run menu of the repository's cloud agents, such as its dev server, each only when pressed. The service edits the list as it stands, and an action keeps its id as it changes. Answers `accepted` with the setup as it then stands, or `rejected` and why.",
      },
      cli: {
        command: ["setup", "actions", "edit"],
        description: "Change one run action in only what the flags name; its id stays",
        flagByInput: {
          actionId: {
            name: "action",
            description: "The action's id, as `vespin setup actions` lists it",
          },
          repository: { name: "repo", description: "The repository, as owner/name, in any casing" },
          label: {
            name: "label",
            description: "What the Run menu and the action's Terminal tab call it",
          },
          command: {
            name: "command",
            description: "The bash it runs from the checkout, such as 'pnpm dev'",
          },
          position: {
            name: "position",
            description: "Its place in the list, from 0; past the end is the last",
          },
          isDefault: {
            name: "default",
            description:
              "Make it the default, which the Run button runs; --no-default makes it no longer the default",
          },
        },
      },
      memberTool: {
        name: "edit_run_action",
        description:
          "Add, change, move, or remove one run action of a repository in a workspace the member is an owner or an admin of, as its Settings › Cloud environment would. A run action is a command a member runs in one of the repository's cloud agents' sandboxes, from the Run menu over the agent's tabs, each only when pressed. With no actionId an action is added with its label and command; with one, that action changes in only what is given, or is removed. The service edits the list as it stands, so an edit never undoes another made meanwhile, and an action keeps its id as it changes. Agents already running list the actions afresh.",
      },
    },
  }),
] as const;
