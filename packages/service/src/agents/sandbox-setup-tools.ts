/**
 * sandbox-setup-tools.ts -- the tools a cloud agent reads its workspace's cloud setup by, and saves the install script, its repository's setup script, and its repository's run actions by, for its starter.
 *
 * `read_sandbox_setup`, `edit_sandbox_setup`, and `edit_run_action` are
 * doors over the one setup operation (`../workspace-sandbox-setup/workspace-sandbox-setup.ts`)
 * that Settings › Cloud environment and the member MCP server's tools of
 * the same names run too, as the agent's starter: any member reads, and only
 * an owner or an admin saves, so an agent saves nothing its starter's own
 * Settings would refuse. A call names no workspace and no repository: it
 * acts on the agent's own, which the catalog offers it only for a cloud
 * agent with a repository (`./tool-catalog/catalog.ts`). Every answer is the
 * setup as it then stands, data the model reads, never a credential.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { workspaceInstallScriptPutRequestSchema } from "@repo/features/workspace-sandbox-setup-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Result, Schema } from "effect";
import {
  ACTION_RESULT_STATUS,
  HOSTED_API_ERROR,
  type UnparsedWireValue,
  type WireRecord,
} from "../core.js";
import type { HostedRefusal } from "../http/http-effect.js";
import {
  RUN_ACTION_EDIT_INPUT,
  RUN_ACTIONS_FULL,
  runActionEdit,
} from "../workspace-sandbox-setup/setup-tool-input.js";
import {
  editRunAction,
  readSandboxSetup,
  saveInstallScript,
  saveRepositorySetup,
} from "../workspace-sandbox-setup/workspace-sandbox-setup.js";
import { agentToolRejected } from "./agent-tools.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";

/** Why a call read or saved nothing, in words the model can act on. */
const SETUP_TOOL_REFUSAL = {
  UNREADABLE: "Not run: the input could not be read; check it against the tool's schema.",
  NOT_FOUND: "Not run: the member who started you is no longer in your workspace.",
  NOT_PERMITTED:
    "Not saved: only an owner or an admin of the workspace saves its cloud setup, and the " +
    "member who started you is neither. Give them what you would save, to save in Settings › " +
    "Cloud environment.",
  NO_ACTION:
    "Not saved: your repository has no run action of that id, or the member who started you " +
    `is no longer in your workspace; ${AGENT_TOOL.READ_SANDBOX_SETUP} lists its actions.`,
  UNAVAILABLE:
    "Not run: the service could not reach the workspace's cloud setup just now. The call may be " +
    "made again.",
} as const;

/** Which script a save replaces. */
const SETUP_SCRIPT_TARGET = {
  INSTALL: "install",
  SETUP: "setup",
} as const;

const READ_SANDBOX_SETUP_INPUT = Schema.Struct({});

const EDIT_SANDBOX_SETUP_INPUT = Schema.Struct({
  target: describeWire(
    Schema.Literals([SETUP_SCRIPT_TARGET.INSTALL, SETUP_SCRIPT_TARGET.SETUP]),
    `${SETUP_SCRIPT_TARGET.INSTALL} for the workspace's install script, which every new sandbox ` +
      `of every repository runs with sudo; ${SETUP_SCRIPT_TARGET.SETUP} for your repository's ` +
      "setup script, which each new sandbox of it runs once after its checkout.",
  ),
  script: describeWire(
    workspaceInstallScriptPutRequestSchema.fields.script,
    "The whole script, which replaces the one that stood; an empty one removes it.",
  ),
});

/** Note that the edit is nested under `edit`, because a tool's input must be an object at its top, and an object may not be a union there. */
const EDIT_RUN_ACTION_INPUT = Schema.Struct({ edit: RUN_ACTION_EDIT_INPUT });

const readSaveAsked = Schema.decodeUnknownResult(EDIT_SANDBOX_SETUP_INPUT);
const readEditAsked = Schema.decodeUnknownResult(EDIT_RUN_ACTION_INPUT);

/** The tools as every cloud agent with a repository is offered them: each its name, its words, and its input schema. */
export const READ_SANDBOX_SETUP_TOOL = {
  name: AGENT_TOOL.READ_SANDBOX_SETUP,
  description:
    "Read your workspace's cloud setup, as Settings › Cloud environment shows it: the install " +
    "script, which every new sandbox of every repository runs with sudo; each repository's " +
    "setup script, which each new sandbox of it runs once after its checkout with the " +
    "workspace's variables; each script with when it was saved and how it last ran; and each " +
    "repository's run actions, the commands in its agents' Run menu, each with its id. Your " +
    `own sandbox ran them as it was made, and ${REPOSITORY_SANDBOX_CONTRACT.PATH.SETUP_LOG} ` +
    "holds what they printed and how they exited.",
  inputSchema: READ_SANDBOX_SETUP_INPUT,
} as const;

export const EDIT_SANDBOX_SETUP_TOOL = {
  name: AGENT_TOOL.EDIT_SANDBOX_SETUP,
  description:
    "Save the workspace's install script or your repository's setup script, as an owner or " +
    "an admin would in Settings › Cloud environment, for the member who started you; it is " +
    "refused where they are neither. The script replaces the one that stood whole, so read it " +
    `first with ${AGENT_TOOL.READ_SANDBOX_SETUP}; an empty script removes it. Sandboxes ` +
    "already running keep what they ran; each new one runs what is saved. Answers `accepted` " +
    "with the setup as it then stands, or `rejected` and why.",
  inputSchema: EDIT_SANDBOX_SETUP_INPUT,
} as const;

export const EDIT_RUN_ACTION_TOOL = {
  name: AGENT_TOOL.EDIT_RUN_ACTION,
  description:
    "Add, change, move, or remove one of your repository's run actions, as an owner or an " +
    "admin would in Settings › Cloud environment, for the member who started you; it is " +
    "refused where they are neither. A run action is a command a member runs from the Run " +
    "menu of the repository's cloud agents, such as its dev server, each only when pressed. " +
    "The service edits the list as it stands, and an action keeps its id as it changes. " +
    "Answers `accepted` with the setup as it then stands, or `rejected` and why.",
  inputSchema: EDIT_RUN_ACTION_INPUT,
} as const;

/** The agent a call acts for: its starter, its workspace, and its repository. */
export interface SetupReach {
  readonly userId: string;
  readonly workspaceId: string;
  readonly repository: string;
}

/** Each refusal of the setup operation in the words above; any other is the setup unavailable. */
const REFUSAL_WORDS = new Map<HostedRefusal["error"], string>([
  [HOSTED_API_ERROR.NOT_FOUND, SETUP_TOOL_REFUSAL.NOT_FOUND],
  [HOSTED_API_ERROR.NOT_PERMITTED, SETUP_TOOL_REFUSAL.NOT_PERMITTED],
]);

/** What a tool answers: the operation's answer, accepted where it saved, or its refusal in words, `refused` naming a refusal of its own first. */
function answered<A extends WireRecord>(
  operation: Effect.Effect<A, HostedRefusal, DatabaseServices>,
  saved: boolean,
  refused: ReadonlyMap<HostedRefusal["error"], string> = new Map(),
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return operation.pipe(
    Effect.map((answer) => (saved ? { status: ACTION_RESULT_STATUS.ACCEPTED, ...answer } : answer)),
    Effect.catch((refusal) =>
      Effect.succeed(
        agentToolRejected(
          refused.get(refusal.error) ??
            REFUSAL_WORDS.get(refusal.error) ??
            SETUP_TOOL_REFUSAL.UNAVAILABLE,
        ),
      ),
    ),
  );
}

/** One call of `read_sandbox_setup`: the workspace's setup as the agent's starter reads it. */
export function runReadSandboxSetup(
  reach: SetupReach,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return answered(readSandboxSetup(reach.userId, reach.workspaceId), false);
}

/** One call of `edit_sandbox_setup`: the install script or the repository's setup script saved as the agent's starter. */
export function runEditSandboxSetup(
  reach: SetupReach,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const asked = readSaveAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(SETUP_TOOL_REFUSAL.UNREADABLE));
  }

  const { target, script } = asked.success;

  return answered(
    target === SETUP_SCRIPT_TARGET.INSTALL
      ? saveInstallScript(reach.userId, reach.workspaceId, script)
      : saveRepositorySetup(reach.userId, reach.workspaceId, reach.repository, script),
    true,
  );
}

/** Each refusal of a run action's edit in its own words, before a save's: the operation answers an action it cannot find as it answers a workspace. */
const RUN_ACTION_REFUSAL_WORDS = new Map<HostedRefusal["error"], string>([
  [HOSTED_API_ERROR.NOT_FOUND, SETUP_TOOL_REFUSAL.NO_ACTION],
  [HOSTED_API_ERROR.INVALID_REQUEST, RUN_ACTIONS_FULL],
]);

/** One call of `edit_run_action`: one of the repository's run actions added, changed, or removed as the agent's starter. */
export function runEditRunAction(
  reach: SetupReach,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const asked = readEditAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(SETUP_TOOL_REFUSAL.UNREADABLE));
  }

  return answered(
    editRunAction(reach.userId, reach.workspaceId, {
      ...runActionEdit(asked.success.edit),
      repository: reach.repository,
      workspaceId: reach.workspaceId,
    }),
    true,
    RUN_ACTION_REFUSAL_WORDS,
  );
}
