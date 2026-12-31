import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { MemberDatabase, WorkspaceDatabase } from "@repo/database/core/scoped-db";
import type { RepositoryUnregistered } from "@repo/database/models/workspace-repositories";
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
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Data, DateTime, Effect, Option, Result } from "effect";
import { workspaceAs } from "../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";

class RunActionEditRefused extends Data.TaggedError("RunActionEditRefused")<{
  readonly refusal: HostedRefusal;
}> {}

function savedOnRepository<A, R>(
  write: Effect.Effect<A, StoreFailure | RepositoryUnregistered, R>,
): Effect.Effect<A, HostedRefusal, R> {
  const settled = write.pipe(
    Effect.map(Result.succeed),
    Effect.catchTag("RepositoryUnregistered", () =>
      Effect.succeed(Result.fail(HOSTED_REFUSAL.NOT_FOUND)),
    ),
  );

  return Effect.flatMap(hostedStoreOrUnavailable(settled), Effect.fromResult);
}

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
): LastRun {
  const run = runs.find(
    (each) => each.script === script && each.repository === (repository?.toLowerCase() ?? null),
  );

  if (run === undefined) return {};
  const { agent } = run;

  return {
    lastRun: {
      ranAt: run.ranAt.getTime(),
      exitCode: run.exitCode,
      agent: { id: agent.id, taskId: agent.taskId, name: agentName(agent) },
    },
  };
}

const setupAnswer = Effect.fn("web/workspaceSandboxSetupAnswer")(function* (
  db: WorkspaceDatabase,
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const [install, scripts, runActions, runs] = yield* hostedStoreOrUnavailable(
    Effect.all([
      readInstallScript(db.workspace.id),
      listRepositorySetups(db),
      listRunActions(db),
      listScriptRuns(db),
    ]),
  );

  const setups = scripts.map((row) => ({
    repository: row.repository,
    script: row.script,
    updatedAt: row.updatedAt.getTime(),
    ...lastRunOf(runs, CLOUD_SETUP_SCRIPT.SETUP, row.repository),
  }));

  return {
    install: Option.match(install, {
      onNone: () => null,
      onSome: (row) => ({
        script: row.script,
        updatedAt: row.updatedAt.getTime(),
        ...lastRunOf(runs, CLOUD_SETUP_SCRIPT.INSTALL, null),
      }),
    }),
    setups,
    archives: [],
    runActions: runActionLists(runActions),
  };
});

export const readSandboxSetup = Effect.fn("web/readSandboxSetup")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);

  return yield* setupAnswer(scoped);
});

export const saveInstallScript = Effect.fn("web/saveInstallScript")(function* (
  db: MemberDatabase,
  workspaceId: string,
  script: string,
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const now = yield* DateTime.nowAsDate;
  yield* hostedStoreOrUnavailable(
    removes(script)
      ? Effect.asVoid(removeInstallScript(scoped))
      : setInstallScript(scoped, script, now),
  );

  return yield* setupAnswer(scoped);
});

export const saveRepositorySetup = Effect.fn("web/saveRepositorySetup")(function* (
  db: MemberDatabase,
  workspaceId: string,
  repository: string,
  script: string,
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const now = yield* DateTime.nowAsDate;
  yield* savedOnRepository(
    removes(script)
      ? Effect.asVoid(removeRepositorySetup(scoped, repository, REPOSITORY_SCRIPT_KIND.SETUP))
      : setRepositorySetup(scoped, repository, REPOSITORY_SCRIPT_KIND.SETUP, script, now),
  );

  return yield* setupAnswer(scoped);
});

export const saveRunActions = Effect.fn("web/saveRunActions")(function* (
  db: MemberDatabase,
  workspaceId: string,
  repository: string,
  actions: readonly RunActionPut[],
): Effect.fn.Return<WorkspaceSandboxSetupAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const now = yield* DateTime.nowAsDate;
  yield* savedOnRepository(setRunActions(scoped, repository, actions, now));

  return yield* setupAnswer(scoped);
});

export const editRunAction = Effect.fn("web/editRunAction")(function* (
  db: MemberDatabase,
  workspaceId: string,
  edit: WorkspaceRunActionEdit,
): Effect.fn.Return<WorkspaceRunActionEditAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const now = yield* DateTime.nowAsDate;
  let at: number | undefined;

  const written = yield* savedOnRepository(
    editRunActions(
      scoped,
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
  const setup = yield* setupAnswer(scoped);

  return actionId === undefined ? setup : { ...setup, actionId };
});
