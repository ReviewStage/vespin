import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readOnlyRepository } from "@repo/database/models/home-repository";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { githubRepositoryFullNameSchema } from "@repo/features/github-repositories-wire";
import {
  SETUP_SCRIPT_TARGET,
  type WorkspaceSandboxSetupAnswer,
  workspaceInstallScriptPutRequestSchema,
} from "@repo/features/workspace-sandbox-setup-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Result, Schema } from "effect";
import {
  ACTION_RESULT_STATUS,
  HOSTED_API_ERROR,
  type UnparsedWireValue,
  type WireRecord,
} from "../core.js";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";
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
import { SETUP_NOT_PERMITTED } from "./tool-catalog/gates.js";

const SETUP_TOOL_REFUSAL = {
  UNREADABLE: "Not run: the input could not be read; check it against the tool's schema.",
  NOT_FOUND: "Not run: the member who started you is no longer in your workspace.",
  NOT_PERMITTED: SETUP_NOT_PERMITTED,
  NO_REPOSITORY: "Not saved: name the repository to save it for, as owner/name.",
  NO_ACTION:
    "Not saved: the repository has no run action of that id, or the member who started you " +
    `is no longer in your workspace; ${AGENT_TOOL.READ_SANDBOX_SETUP} lists its actions.`,
  UNAVAILABLE:
    "Not run: the service could not reach the workspace's cloud setup just now. The call may be " +
    "made again.",
} as const;

const READ_SANDBOX_SETUP_INPUT = Schema.Struct({});

const SETUP_REPOSITORY_INPUT = Schema.optionalKey(
  describeWire(
    githubRepositoryFullNameSchema,
    "The repository to save it for, as owner/name. Left out, it is the repository your " +
      "instructions' own values name, or else your workspace's only connected one; required " +
      "where there is neither.",
  ),
);

const EDIT_SANDBOX_SETUP_INPUT = Schema.Struct({
  target: describeWire(
    Schema.Literals([SETUP_SCRIPT_TARGET.INSTALL, SETUP_SCRIPT_TARGET.SETUP]),
    `${SETUP_SCRIPT_TARGET.INSTALL} for the workspace's install script, which every new sandbox ` +
      `of every repository runs with sudo; ${SETUP_SCRIPT_TARGET.SETUP} for a repository's ` +
      "setup script, which each new sandbox of it runs once after its checkout.",
  ),
  repository: SETUP_REPOSITORY_INPUT,
  script: describeWire(
    workspaceInstallScriptPutRequestSchema.fields.script,
    "The whole script, which replaces the one that stood; an empty one removes it.",
  ),
});

const EDIT_RUN_ACTION_INPUT = Schema.Struct({
  repository: SETUP_REPOSITORY_INPUT,
  edit: RUN_ACTION_EDIT_INPUT,
});

const readSaveAsked = Schema.decodeUnknownResult(EDIT_SANDBOX_SETUP_INPUT);
const readEditAsked = Schema.decodeUnknownResult(EDIT_RUN_ACTION_INPUT);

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
    "Save the workspace's install script or a repository's setup script, as an owner or " +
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
    "Add, change, move, or remove one of a repository's run actions, as an owner or an " +
    "admin would in Settings › Cloud environment, for the member who started you; it is " +
    "refused where they are neither. A run action is a command a member runs from the Run " +
    "menu of the repository's cloud agents, such as its dev server, each only when pressed. " +
    "The service edits the list as it stands, and an action keeps its id as it changes. " +
    "Answers `accepted` with the setup as it then stands, or `rejected` and why.",
  inputSchema: EDIT_RUN_ACTION_INPUT,
} as const;

export interface SetupReach {
  readonly userId: string;
  readonly workspaceId: string;
  readonly repository: string | null;
}

const REFUSAL_WORDS = new Map<HostedRefusal["error"], string>([
  [HOSTED_API_ERROR.NOT_FOUND, SETUP_TOOL_REFUSAL.NOT_FOUND],
  [HOSTED_API_ERROR.NOT_PERMITTED, SETUP_TOOL_REFUSAL.NOT_PERMITTED],
]);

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

function sameRepository(first: string, second: string): boolean {
  return first.toLowerCase() === second.toLowerCase();
}

function savedForRepository(
  reach: SetupReach,
  named: string | undefined,
  save: (repository: string) => Effect.Effect<WireRecord, HostedRefusal, DatabaseServices>,
  refused?: ReadonlyMap<HostedRefusal["error"], string>,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const repositoryOf = Effect.gen(function* () {
    const known = named ?? reach.repository;

    if (known !== null) return known;

    const db = yield* memberDb(reach.userId);

    return yield* hostedStoreOrUnavailable(readOnlyRepository(db, reach.workspaceId));
  });

  return repositoryOf.pipe(
    Effect.matchEffect({
      onFailure: () => Effect.succeed(agentToolRejected(SETUP_TOOL_REFUSAL.UNAVAILABLE)),
      onSuccess: (repository) =>
        repository === null
          ? Effect.succeed(agentToolRejected(SETUP_TOOL_REFUSAL.NO_REPOSITORY))
          : answered(save(repository), true, refused),
    }),
  );
}

function replacedAction(
  standing: WorkspaceSandboxSetupAnswer,
  repository: string,
  actionId: string | undefined,
): WireRecord {
  if (actionId === undefined) return {};

  const action = standing.runActions
    ?.find((list) => sameRepository(list.repository, repository))
    ?.actions.find((each) => each.id === actionId);

  return action === undefined ? {} : { replaced: { ...action } };
}

export function runReadSandboxSetup(
  reach: SetupReach,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return answered(
    Effect.flatMap(memberDb(reach.userId), (db) => readSandboxSetup(db, reach.workspaceId)),
    false,
  );
}

export function runEditSandboxSetup(
  reach: SetupReach,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const asked = readSaveAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(SETUP_TOOL_REFUSAL.UNREADABLE));
  }

  const { target, script } = asked.success;

  if (target === SETUP_SCRIPT_TARGET.INSTALL) {
    return answered(
      Effect.gen(function* () {
        const db = yield* memberDb(reach.userId);
        const standing = yield* readSandboxSetup(db, reach.workspaceId);
        const saved = yield* saveInstallScript(db, reach.workspaceId, script);

        return { ...saved, replaced: standing.install?.script ?? null };
      }),
      true,
    );
  }

  return savedForRepository(reach, asked.success.repository, (repository) =>
    Effect.gen(function* () {
      const db = yield* memberDb(reach.userId);
      const standing = yield* readSandboxSetup(db, reach.workspaceId);
      const saved = yield* saveRepositorySetup(db, reach.workspaceId, repository, script);

      return {
        ...saved,
        repository,
        replaced:
          standing.setups.find((setup) => sameRepository(setup.repository, repository))?.script ??
          null,
      };
    }),
  );
}

const RUN_ACTION_REFUSAL_WORDS = new Map<HostedRefusal["error"], string>([
  [HOSTED_API_ERROR.NOT_FOUND, SETUP_TOOL_REFUSAL.NO_ACTION],
  [HOSTED_API_ERROR.INVALID_REQUEST, RUN_ACTIONS_FULL],
]);

export function runEditRunAction(
  reach: SetupReach,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const asked = readEditAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(SETUP_TOOL_REFUSAL.UNREADABLE));
  }

  const edit = runActionEdit(asked.success.edit);

  return savedForRepository(
    reach,
    asked.success.repository,
    (repository) =>
      Effect.gen(function* () {
        const db = yield* memberDb(reach.userId);
        const standing = yield* readSandboxSetup(db, reach.workspaceId);

        const edited = yield* editRunAction(db, reach.workspaceId, {
          ...edit,
          repository,
          workspaceId: reach.workspaceId,
        });

        return {
          ...edited,
          repository,
          ...replacedAction(standing, repository, edit.actionId),
        };
      }),
    RUN_ACTION_REFUSAL_WORDS,
  );
}
