import type { DatabaseServices } from "@repo/database/core/query";
import {
  listScriptRuns,
  type WorkspaceScriptRun,
} from "@repo/database/models/workspace-sandbox-script-run-store";
import {
  editRunActions,
  listRepositorySetups,
  listRunActions,
  type RunActionWrite,
  readInstallScript,
  removeInstallScript,
  removeRepositorySetup,
  setInstallScript,
  setRepositorySetup,
  setRunActions,
  type WorkspaceRunAction,
} from "@repo/database/models/workspace-sandbox-script-store";
import { agentName } from "@repo/features/model-label";
import {
  CLOUD_SETUP_SCRIPT,
  type CloudSetupScript,
  type CloudSetupScriptRun,
  REPOSITORY_SCRIPT_KIND,
  type RepositoryRunActions,
  RUN_ACTION_AVAILABILITY,
  type RunActionPut,
  WORKSPACE_SANDBOX_SETUP_BOUNDS,
  type WorkspaceRunActionEdit,
  type WorkspaceRunActionEditAnswer,
  type WorkspaceSandboxSetupAnswer,
} from "@repo/features/workspace-sandbox-setup-wire";
import { Data, DateTime, Effect, Option, Result } from "effect";
import { answeredWorkspace, managedWorkspace } from "../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";

class RunActionEditRefused extends Data.TaggedError("RunActionEditRefused")<{
  readonly refusal: HostedRefusal;
}> {}

function removes(script: string): boolean {
  return script.trim().length === 0;
}

function runActionLists(rows: readonly WorkspaceRunAction[]): RepositoryRunActions[] {
  const lists: RepositoryRunActions[] = [];

  for (const row of rows) {
    const action = {
      id: row.id,
      label: row.label,
      command: row.command,
      ...(row.icon === null ? undefined : { icon: row.icon }),
      ...(row.isDefault ? { isDefault: true } : undefined),
      ...(row.availableIn === RUN_ACTION_AVAILABILITY.BOTH
        ? undefined
        : { availableIn: row.availableIn }),
    };

    const last = lists.at(-1);

    if (last !== undefined && last.repository.toLowerCase() === row.repository.toLowerCase()) {
      lists[lists.length - 1] = {
        ...last,
        actions: [...last.actions, action],
        updatedAt: Math.max(last.updatedAt, row.updatedAt.getTime()),
      };
    } else {
      lists.push({
        repository: row.repository,
        actions: [action],
        updatedAt: row.updatedAt.getTime(),
      });
    }
  }

  return lists;
}

function placed(
  list: readonly RunActionWrite[],
  action: RunActionWrite,
  position: number,
): RunActionWrite[] {
  return [...list.slice(0, position), action, ...list.slice(position)];
}

interface EditedRunActions {
  readonly actions: readonly RunActionWrite[];
  readonly at?: number;
}

function editedRunActions(
  standing: readonly WorkspaceRunAction[],
  edit: WorkspaceRunActionEdit,
): Result.Result<EditedRunActions, HostedRefusal> {
  const list: RunActionWrite[] = standing.map((row) => ({
    id: row.id,
    label: row.label,
    command: row.command,
    icon: row.icon ?? undefined,
    isDefault: row.isDefault,
    availableIn: row.availableIn,
  }));

  let edited: RunActionWrite;
  let next: RunActionWrite[];

  if (edit.actionId === undefined) {
    const { label, command } = edit;

    if (edit.remove === true || label === undefined || command === undefined) {
      return Result.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    if (list.length >= WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS) {
      return Result.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    edited = { label, command, icon: edit.icon ?? undefined, isDefault: edit.isDefault === true };
    next = placed(list, edited, edit.position ?? list.length);
  } else {
    const at = list.findIndex((action) => action.id === edit.actionId);
    const found = list[at];

    if (found === undefined) return Result.fail(HOSTED_REFUSAL.NOT_FOUND);
    const rest = list.filter((_, index) => index !== at);

    if (edit.remove === true) return Result.succeed({ actions: rest });
    edited = {
      ...found,
      ...(edit.label === undefined ? undefined : { label: edit.label }),
      ...(edit.command === undefined ? undefined : { command: edit.command }),
      ...(edit.icon === undefined ? undefined : { icon: edit.icon ?? undefined }),
      ...(edit.isDefault === undefined ? undefined : { isDefault: edit.isDefault }),
    };
    next = placed(rest, edited, edit.position ?? at);
  }

  const at = next.indexOf(edited);

  if (edited.isDefault !== true) return Result.succeed({ actions: next, at });

  return Result.succeed({
    actions: next.map((action) => (action === edited ? action : { ...action, isDefault: false })),
    at,
  });
}

type LastRun = { readonly lastRun?: CloudSetupScriptRun };

function lastRunOf(
  runs: readonly WorkspaceScriptRun[],
  script: CloudSetupScript,
  repository: string | null,
  admitTaskless: boolean,
): LastRun {
  const run = runs.find(
    (each) => each.script === script && each.repository === (repository?.toLowerCase() ?? null),
  );

  if (run === undefined) return {};
  const { agent } = run;

  if (agent.taskId === null && !admitTaskless) return {};

  return {
    lastRun: {
      ranAt: run.ranAt.getTime(),
      exitCode: run.exitCode,
      agent: { id: agent.id, taskId: agent.taskId, name: agentName(agent) },
    },
  };
}

const setupAnswer = Effect.fn("web/workspaceSandboxSetupAnswer")(function* (
  workspaceId: string,
  userId: string,
  admitTaskless = true,
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const [install, scripts, runActions, runs] = yield* hostedStoreOrUnavailable(
    Effect.all([
      readInstallScript(workspaceId),
      listRepositorySetups(workspaceId),
      listRunActions(workspaceId),
      listScriptRuns(workspaceId, userId),
    ]),
  );

  const setups = scripts
    .filter((row) => row.kind === REPOSITORY_SCRIPT_KIND.SETUP)
    .map((row) => ({
      repository: row.repository,
      script: row.script,
      updatedAt: row.updatedAt.getTime(),
      ...lastRunOf(runs, CLOUD_SETUP_SCRIPT.SETUP, row.repository, admitTaskless),
    }));

  return {
    install: Option.match(install, {
      onNone: () => null,
      onSome: (row) => ({
        script: row.script,
        updatedAt: row.updatedAt.getTime(),
        ...lastRunOf(runs, CLOUD_SETUP_SCRIPT.INSTALL, null, admitTaskless),
      }),
    }),
    setups,
    archives: [],
    runActions: runActionLists(runActions),
  };
});

export const readSandboxSetup = Effect.fn("web/readSandboxSetup")(function* (
  userId: string,
  workspaceId: string,
  admitTaskless = true,
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);

  return yield* setupAnswer(workspace.id, userId, admitTaskless);
});

export const saveInstallScript = Effect.fn("web/saveInstallScript")(function* (
  userId: string,
  workspaceId: string,
  script: string,
  admitTaskless = true,
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(
    removes(script)
      ? Effect.asVoid(removeInstallScript(workspace.id))
      : setInstallScript(workspace.id, script, now),
  );

  return yield* setupAnswer(workspace.id, userId, admitTaskless);
});

export const saveRepositorySetup = Effect.fn("web/saveRepositorySetup")(function* (
  userId: string,
  workspaceId: string,
  repository: string,
  script: string,
  admitTaskless = true,
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(
    removes(script)
      ? Effect.asVoid(removeRepositorySetup(workspace.id, repository, REPOSITORY_SCRIPT_KIND.SETUP))
      : setRepositorySetup(workspace.id, repository, REPOSITORY_SCRIPT_KIND.SETUP, script, now),
  );

  return yield* setupAnswer(workspace.id, userId, admitTaskless);
});

export const saveRunActions = Effect.fn("web/saveRunActions")(function* (
  userId: string,
  workspaceId: string,
  repository: string,
  actions: readonly RunActionPut[],
  admitTaskless = true,
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(setRunActions(workspace.id, repository, actions, now));

  return yield* setupAnswer(workspace.id, userId, admitTaskless);
});

export const editRunAction = Effect.fn("web/editRunAction")(function* (
  userId: string,
  workspaceId: string,
  edit: WorkspaceRunActionEdit,
  admitTaskless = true,
): Effect.fn.Return<WorkspaceRunActionEditAnswer, HostedRefusal, DatabaseServices> {
  const workspace = yield* managedWorkspace(userId, workspaceId);
  const now = yield* DateTime.nowAsDate;
  let at: number | undefined;

  const written = yield* hostedStoreOrUnavailable(
    editRunActions(
      workspace.id,
      edit.repository,
      (standing) =>
        Result.match(editedRunActions(standing, edit), {
          onSuccess: (edited) => {
            at = edited.at;

            return Effect.succeed(edited.actions);
          },
          onFailure: (refusal) => Effect.fail(new RunActionEditRefused({ refusal })),
        }),
      now,
    ).pipe(
      Effect.map(Result.succeed),
      Effect.catchTag("RunActionEditRefused", ({ refusal }) =>
        Effect.succeed(Result.fail(refusal)),
      ),
    ),
  );

  if (Result.isFailure(written)) return yield* Effect.fail(written.failure);
  const actionId = at === undefined ? undefined : written.success[at];
  const setup = yield* setupAnswer(workspace.id, userId, admitTaskless);

  return actionId === undefined ? setup : { ...setup, actionId };
});
