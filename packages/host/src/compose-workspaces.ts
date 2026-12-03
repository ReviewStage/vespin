import {
  HOSTED_API_ERROR,
  type HostedAdminClient,
  type HostedGitHubConnectionClient,
  type HostedWorkspaceClient,
  WORKSPACE_CALL_FAILURE,
  type WorkspaceCallFailure,
  type WorkspaceCallResult,
} from "@repo/features";
import { ADMIN_UNANSWERED } from "@repo/features/admin-wire";
import {
  PRODUCT_EVENT,
  PRODUCT_SETTING_VALUE,
  type RecordProductEvent,
} from "@repo/features/analytics";
import {
  type BillingDailyUsageAnswer,
  type BillingStatusAnswer,
  billingDailyUsageAnswerSchema,
  billingStatusAnswerSchema,
} from "@repo/features/billing-wire";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import {
  type GitHubRepositoriesAnswer,
  type WorkspaceTokenRepository,
  workspaceTokenRepositorySchema,
} from "@repo/features/github-repositories-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type SlackBotChannel,
  type SlackListedChannel,
  slackListedChannelSchema,
  type WorkspaceSlackBot,
} from "@repo/features/slack-bot-wire";
import {
  GITHUB_DISCONNECT_FAILURE,
  TASK_CALL_FAILURE,
  TASKS_READ,
  type TasksView,
  type TasksWorkspaceAnswer,
  type TasksWorkspaceAppRepositorySetParams,
  type TasksWorkspaceExperimentSetParams,
  type TasksWorkspaceInvitationsAnswer,
  type TasksWorkspaceInviteParams,
  type TasksWorkspaceMemberRemoveParams,
  type TasksWorkspaceMemberRoleParams,
  type TasksWorkspaceMembersAnswer,
  type TasksWorkspaceRenameParams,
  type TasksWorkspaceSentryAnswer,
  type TasksWorkspaceSlackBotAnswer,
  type TasksWorkspaceSlugSetParams,
  type TasksWorkspaceTokenRepositoriesAnswer,
  type TasksWorkspaceTokenRepositorySetParams,
} from "@repo/features/tasks-view";
import { WORKSPACE_ENVIRONMENT_READ } from "@repo/features/workspace-environment-live";
import type {
  WorkspaceEnvironmentAnswer,
  WorkspaceVariablesSaveRequest,
} from "@repo/features/workspace-environment-wire";
import { WORKSPACE_INTEGRATIONS_READ } from "@repo/features/workspace-integrations-live";
import type { WorkspaceInvitation } from "@repo/features/workspace-invitation-wire";
import {
  WORKSPACE_INVITATIONS_READ,
  WORKSPACE_MEMBERS_READ,
  WORKSPACES_READ,
} from "@repo/features/workspace-live";
import { managesWorkspace } from "@repo/features/workspace-role";
import { WORKSPACE_SANDBOX_MOVED_READ } from "@repo/features/workspace-sandbox-moved-live";
import {
  type WorkspaceSandboxSetupAnswer,
  workspaceSandboxSetupAnswerSchema,
} from "@repo/features/workspace-sandbox-setup-wire";
import {
  type WorkspaceSandboxSizeAnswer,
  workspaceSandboxSizeAnswerSchema,
} from "@repo/features/workspace-sandbox-size-wire";
import {
  WORKSPACE_SLUG_PROBLEM,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";
import { carried, GATEWAY_EVENT, GATEWAY_METHOD } from "@repo/gateway";
import {
  EXPERIMENT,
  EXPERIMENT_COUNTED_AS,
  EXPERIMENT_SCOPE_COUNTED_AS,
  experimentOn,
  experimentScope,
  isExperiment,
} from "@repo/settings";
import { declaredWrite, type EntityPool, keptOf } from "@repo/sync";
import {
  Clock,
  Duration,
  Effect,
  Exit,
  FiberHandle,
  FiberMap,
  Option,
  Predicate,
  Schema,
  Scope,
  Stream,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { slackNotificationsWritten } from "./account-preferences-follow.js";
import {
  ALREADY_INVITED_REFUSAL,
  GITHUB_LAST_SIGN_IN_REFUSAL,
  WORKSPACE_NOT_PERMITTED_REFUSAL,
  WORKSPACE_SLUG_REFUSAL,
} from "./acts.js";
import type { AppRepositoryWrites } from "./app-repository-writes.js";
import {
  type AppTokenRepositories,
  type AppWorkspacePhoto,
  type AppWorkspacePhotos,
  NO_KEYS_HELD,
} from "./app-state.js";
import { workspaceExperimentChoices } from "./app-state-reads.js";
import type { AccountComposer } from "./compose-account.js";
import type { Composer } from "./composer.js";
import { type TASKS_ACTS, type WORKSPACE_ACTS, WORKSPACE_FOLLOWS } from "./contract/index.js";
import type { HostMethodTable } from "./gateway-door.js";
import { heldFetch, unfetched } from "./held-fetch.js";
import {
  type ExperimentOn,
  gatedKept,
  type HeldKeeping,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
} from "./held-kept.js";
import { ActRefused, type HostActTable, liveTold } from "./host-acts.js";
import type { HostKernel } from "./host-kernel.js";
import type { KeptContent } from "./kept-content.js";
import { FOLLOW_BACKOFF, LIVE_GONE, LiveBroken } from "./live-follow.js";
import { keptPersonMachines, PersonMachinesKey } from "./person-page-reads.js";
import type { RunMode } from "./run-mode.js";
import { type TokenRepositoryWrites, tokenRepositoryWrites } from "./token-repository-writes.js";
import type { WindowFocus } from "./window-focus.js";
import {
  type EnvironmentWritten,
  workspaceEnvironmentReads,
} from "./workspace-environment-follow.js";
import {
  heldWorkspaceIntegrations,
  sentryDisconnect,
  slackBotAnswered,
  slackBotChannel,
  slackBotDisconnect,
  slackBotRepository,
} from "./workspace-integrations-follow.js";
import { workspaceInvitationsReads } from "./workspace-invitations-read.js";
import {
  type MemberMoved,
  type MemberWritten,
  workspaceMembersReads,
} from "./workspace-members-read.js";
import {
  type AskedOver,
  type WorkspaceRows,
  type WorkspaceWritten,
  workspaceRows,
  workspaceWrite,
} from "./workspace-rows.js";
import { workspaceSandbox } from "./workspace-sandbox.js";
import { workspacesMoves } from "./workspaces-follow.js";

const GITHUB_READ_EVERY = Duration.minutes(1);

const GITHUB_PAGE_UNANSWERED = { failure: TASK_CALL_FAILURE.UNANSWERED } as const;

const WORKSPACE_UNANSWERED = { failure: WORKSPACE_CALL_FAILURE.UNANSWERED } as const;

/** A workspace's repositories after an App repository's check or uncheck: as they then stand, or why there are none. */
type TasksWorkspaceAppRepositoryAnswer =
  | { readonly listing: GitHubRepositoriesAnswer }
  | { readonly failure: WorkspaceCallFailure };

const WORKSPACE_REFUSAL: Partial<Record<WorkspaceCallFailure, string>> = {
  [WORKSPACE_CALL_FAILURE.NOT_PERMITTED]: WORKSPACE_NOT_PERMITTED_REFUSAL,
  [WORKSPACE_CALL_FAILURE.ALREADY_INVITED]: ALREADY_INVITED_REFUSAL,
  [WORKSPACE_CALL_FAILURE.SLUG_MALFORMED]: WORKSPACE_SLUG_REFUSAL[WORKSPACE_SLUG_PROBLEM.MALFORMED],
  [WORKSPACE_CALL_FAILURE.SLUG_RESERVED]: WORKSPACE_SLUG_REFUSAL[WORKSPACE_SLUG_PROBLEM.RESERVED],
  [WORKSPACE_CALL_FAILURE.SLUG_TAKEN]: WORKSPACE_SLUG_REFUSAL[WORKSPACE_SLUG_PROBLEM.TAKEN],
};

const WORKSPACES_TASKS_ACT = {
  GITHUB_CONNECT: "GITHUB_CONNECT",
  GITHUB_DISCONNECT: "GITHUB_DISCONNECT",
  ADMIN_READ: "ADMIN_READ",
  ADMIN_FAVORITE: "ADMIN_FAVORITE",
} as const satisfies Readonly<Record<string, keyof typeof TASKS_ACTS>>;

export type WorkspacesTasksAct = (typeof WORKSPACES_TASKS_ACT)[keyof typeof WORKSPACES_TASKS_ACT];

export interface WorkspacesClient {
  workspaces: Pick<
    HostedWorkspaceClient,
    | "liveRead"
    | "create"
    | "rename"
    | "setSlug"
    | "setExperiment"
    | "setPhoto"
    | "githubConnect"
    | "githubDisconnect"
    | "sentryInstall"
    | "sentryDisconnect"
    | "slackBot"
    | "slackBotConnect"
    | "slackBotInstall"
    | "slackBotDisconnect"
    | "slackBotNotifications"
    | "slackBotRepository"
    | "slackBotChannel"
    | "photo"
    | "removeMember"
    | "tokenRepositories"
    | "setTokenRepository"
    | "setAppRepository"
    | "environment"
    | "putVariable"
    | "saveVariables"
    | "deleteVariable"
    | "sandboxSetup"
    | "machines"
    | "putInstallScript"
    | "putRepositorySetup"
    | "putRunActions"
    | "sandboxSize"
    | "putSandboxSize"
    | "billingStatus"
    | "billingMembers"
    | "billingDaily"
    | "billingBreakdown"
    | "billingTokens"
    | "billingActivity"
    | "billingSetup"
    | "billingPortal"
    | "changeRole"
    | "transfer"
    | "leave"
    | "delete"
    | "invite"
    | "cancelInvitation"
  >;
  github: Pick<HostedGitHubConnectionClient, "status" | "connect" | "disconnect">;
  admin: Pick<HostedAdminClient, "read" | "favorite">;
}

export interface OpenTaskLeaving {
  readonly workspaceId: string | undefined;
  readonly close: Effect.Effect<void>;
}

export interface TasksForWorkspaces {
  view: () => Pick<TasksView, "workspaces" | "workspacesStatus">;
  draw: (next: Partial<Pick<TasksView, "workspaces" | "workspacesStatus" | "github">>) => void;
  repositoriesMovedIn: (workspaceIds: ReadonlySet<string>) => Effect.Effect<void>;
  /** The App repository checks drawn over the tasks' repository lists, which a workspace's check or uncheck writes through. */
  appRepositoryWritten: AppRepositoryWrites;
  openTaskLeaving: () => OpenTaskLeaving;
}

export interface WorkspacesDependencies {
  kernel: Pick<HostKernel, "emit" | "now" | "createId"> & {
    runMode: Pick<RunMode, "sendsNetwork">;
  };
  account: Pick<AccountComposer, "capabilitiesActive">;
  client: WorkspacesClient;
  accountId: () => string | undefined;
  member: () => { readonly userId: string; readonly name: string } | undefined;
  kept: Pick<KeptContent, "clear">;
  focus: WindowFocus;
  pool: EntityPool;
  githubMoved: Effect.Effect<void>;
  modelsMoved: Effect.Effect<void>;
  /** Told after the workspaces are drawn, by the follow's answer or by a write such as an experiment set in Settings, so a read gated on an experiment reads the gate again, as the kept Inbox counts do. */
  workspacesDrawn?: Effect.Effect<void>;
  recordProductEvent: RecordProductEvent;
  tasks: TasksForWorkspaces;
  /** Where the account keeps the workspaces' Settings reads across a launch; none keeps nothing past the session. */
  held?: HeldKeptStore | undefined;
  /** Whether Instant surfaces is on in a workspace, behind which its Settings reads are kept; none keeps none of them. */
  instant?: ExperimentOn | undefined;
}

export interface WorkspacesComposer extends Composer {
  readonly acts: HostActTable<typeof WORKSPACE_ACTS> &
    HostActTable<typeof WORKSPACE_FOLLOWS> &
    Pick<HostActTable<typeof TASKS_ACTS>, WorkspacesTasksAct>;
  laid: Effect.Effect<void>;
  open: Effect.Effect<void>;
  reset: Effect.Effect<void>;
  refreshed: Effect.Effect<void>;
}

interface WorkspacesReach {
  readonly dependencies: WorkspacesDependencies;
  readonly served: <Answer, Failure>(
    call: Effect.Effect<Answer, Failure, HttpClient.HttpClient>,
  ) => Effect.Effect<Answer, Failure>;
  readonly gate: () => boolean;
}

type WorkspaceSealed<Answer> = (
  poll: boolean,
  after?: string,
  sync?: string,
) => Effect.Effect<
  Answer | { readonly failure: string; readonly cause?: FailureFacts; readonly gone: boolean }
>;

function workspaceRefused(
  failure: WorkspaceCallFailure,
  cause?: FailureFacts,
): Effect.Effect<never, ActRefused> {
  const sentence = WORKSPACE_REFUSAL[failure];

  return Effect.fail(
    new ActRefused({
      ...(sentence === undefined ? undefined : { sentence }),
      ...(cause === undefined ? undefined : { cause }),
    }),
  );
}

/** Whether the workspace draws its writes at once, as its Instant surfaces experiment asks; each waits on the service where not. */
function instantIn(dependencies: WorkspacesDependencies, workspaceId: string): boolean {
  return experimentOn(
    workspaceExperimentChoices(dependencies.tasks.view().workspaces, workspaceId),
    EXPERIMENT.INSTANT_SURFACES,
  );
}

function isFailed<Answer>(
  sealed: Answer | { readonly failure: string },
): sealed is { readonly failure: string } {
  return Predicate.isObjectOrArray(sealed) && "failure" in sealed;
}

function workspaceAnswered<const Field extends string>(field: Field) {
  return <Value>(
    answer: { readonly [Key in Field]: Value } | { readonly failure: WorkspaceCallFailure },
  ): Effect.Effect<Value, ActRefused> =>
    // SAFETY: an answer that carries no failure is the value under `field`, by its type.
    "failure" in answer ? workspaceRefused(answer.failure) : Effect.succeed(answer[field]);
}

function listedChannel({
  repository: _repository,
  ...channel
}: SlackBotChannel): SlackListedChannel {
  return channel;
}

/** The refusals that say the reader may no longer read a workspace's Slack channels: no longer its owner or admin, or the workspace gone. */
const SLACK_DENIED: ReadonlySet<string> = new Set([
  WORKSPACE_CALL_FAILURE.NOT_PERMITTED,
  WORKSPACE_CALL_FAILURE.NOT_FOUND,
]);

/**
 * What failed beneath a read of a workspace's Slack channels, the refusal
 * named, so the page says why in words rather than drawing no channels, and
 * a denial (`SLACK_DENIED`) lets the kept copy go at once.
 */
function slackRefused(
  failure: WorkspaceCallFailure,
  cause: FailureFacts | undefined,
): FailureFacts {
  return { ...(cause ?? { _tag: FAILURE_FACT.HOSTED_REFUSED }), refusal: failure };
}

/** Whether the account's list holds `workspaceId` with the reader neither its owner nor an admin. */
function notManaged(dependencies: WorkspacesDependencies, workspaceId: string): boolean {
  const workspace = dependencies.tasks.view().workspaces.find((each) => each.id === workspaceId);

  return workspace !== undefined && !managesWorkspace(workspace);
}

/** The workspaces whose Settings reads a device keeps, the most recently read first. */
const KEPT_WORKSPACES = 16;

/**
 * One of a workspace's Settings reads kept in `store` under `read`, by the
 * workspace, behind Instant surfaces in that workspace (`gatedKept`).
 */
function keptWorkspaceRead<Rows, Kept>(
  dependencies: Pick<WorkspacesDependencies, "held" | "instant">,
  read: string,
  schema: Schema.Codec<Kept, unknown>,
  keptOf: (rows: Rows) => Kept,
  rowsOf: (kept: Kept) => Rows,
): HeldKeeping<string, Rows> {
  const store = dependencies.held;

  return gatedKept(
    store === undefined
      ? NOT_STORED
      : keptHeld(store, {
          read,
          version: 1,
          entries: KEPT_WORKSPACES,
          keyOf: (workspaceId: string) => workspaceId,
          schema,
          keptOf,
          rowsOf,
        }),
    (workspaceId) => dependencies.instant?.(workspaceId) === true,
  );
}

function slackBotOf(answer: WorkspaceCallResult<WorkspaceSlackBot>): TasksWorkspaceSlackBotAnswer {
  return answer.ok ? { slackBot: answer.answer } : { failure: answer.failure };
}

function membersMoved(
  answered: readonly WorkspaceMember[],
  userIds: readonly (string | undefined)[],
): MemberMoved[] {
  return userIds.flatMap((userId) => {
    if (userId === undefined) return [];
    const member = answered.find((each) => each.userId === userId);

    return [member === undefined ? { userId, gone: true } : { userId, role: member.role }];
  });
}

function workspaceSeal<Answer>(
  { dependencies, served, gate }: WorkspacesReach,
  seal: (
    userId: string,
    poll: boolean,
    after: string | undefined,
    sync: string | undefined,
  ) => Effect.Effect<
    Answer | { readonly failure: string; readonly cause?: FailureFacts },
    never,
    HttpClient.HttpClient
  >,
): WorkspaceSealed<Answer> {
  const userId = dependencies.accountId();

  return (poll, after, sync) =>
    gate() && userId !== undefined
      ? Effect.map(served(seal(userId, poll, after, sync)), (sealed) => {
          if (!isFailed(sealed)) return sealed;

          return {
            failure: sealed.failure,
            ...("cause" in sealed && { cause: sealed.cause }),
            gone:
              sealed.failure === LIVE_SIGNED_OUT.failure ||
              sealed.failure === WORKSPACE_CALL_FAILURE.NOT_FOUND ||
              sealed.failure === WORKSPACE_CALL_FAILURE.NOT_PERMITTED,
          };
        })
      : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true });
}

/** A workspace photo as a device keeps it: its version and its data address. */
const keptPhotoSchema = Schema.Struct({ version: Schema.String, url: Schema.String });

/**
 * Each listed workspace's photo, fetched as its version moves and told on
 * its slice. Where Instant surfaces is on in the workspace, the photo last
 * fetched is kept on the account's disk by the workspace (`keptWorkspaceRead`),
 * and one kept at the version the list names is laid at once on a launch in
 * place of the fetch, since a version names one photo; any other version is
 * fetched as before.
 */
function workspacePhotos({ dependencies, served, gate }: WorkspacesReach) {
  return Effect.gen(function* () {
    const { kernel, client, tasks } = dependencies;

    const kept = keptOf(
      keptWorkspaceRead(
        dependencies,
        "workspace-photo",
        keptPhotoSchema,
        (photo: AppWorkspacePhoto) => photo,
        (photo): AppWorkspacePhoto => photo,
      ),
    );

    let photos: AppWorkspacePhotos = NO_KEYS_HELD;
    const photoFetches = yield* FiberMap.make<string>();
    const photosAsked = new Map<string, string>();

    const tellPhotos = (next: AppWorkspacePhotos) => {
      photos = next;
      kernel.emit(GATEWAY_EVENT.WORKSPACE_PHOTOS_CHANGED, carried(photos));
    };

    const photoFetched = (workspaceId: string, version: string) =>
      Effect.gen(function* () {
        const photo = yield* served(client.workspaces.photo(workspaceId));

        if (photosAsked.get(workspaceId) === version) photosAsked.delete(workspaceId);

        if (!photo.ok) return;
        const url = `data:${photo.answer.contentType};base64,${photo.answer.base64}`;
        tellPhotos({ ...photos, [workspaceId]: { rows: { version, url } } });
        yield* kept?.keep(workspaceId, { version, url }) ?? Effect.void;
      });

    const photoShown = (workspaceId: string, version: string) =>
      Effect.gen(function* () {
        const stood = yield* kept?.loaded(workspaceId) ?? Effect.undefined;

        if (stood?.version !== version) return yield* photoFetched(workspaceId, version);

        if (photosAsked.get(workspaceId) === version) photosAsked.delete(workspaceId);
        tellPhotos({ ...photos, [workspaceId]: { rows: stood } });
      });

    const photosListed = Effect.suspend(() => {
      if (!gate()) return Effect.void;
      const listed = new Map<string, string>();

      for (const each of tasks.view().workspaces) {
        if (each.photoVersion !== undefined) listed.set(each.id, each.photoVersion);
      }

      const held = Object.entries(photos).filter(
        ([workspaceId, read]) => listed.get(workspaceId) === read.rows?.version,
      );

      if (held.length !== Object.keys(photos).length) tellPhotos(Object.fromEntries(held));

      return Effect.gen(function* () {
        for (const workspaceId of [...photosAsked.keys()]) {
          if (listed.has(workspaceId)) continue;
          photosAsked.delete(workspaceId);
          yield* FiberMap.remove(photoFetches, workspaceId);
        }

        for (const [workspaceId, version] of listed) {
          if (photos[workspaceId]?.rows?.version === version) continue;

          if (photosAsked.get(workspaceId) === version) continue;
          photosAsked.set(workspaceId, version);
          yield* FiberMap.run(photoFetches, workspaceId, photoShown(workspaceId, version));
        }
      });
    });

    const reset = Effect.gen(function* () {
      yield* FiberMap.clear(photoFetches);
      photosAsked.clear();
      tellPhotos(NO_KEYS_HELD);
    });

    return { photosListed, reset };
  });
}

interface ExperimentsAnswered {
  last: string | undefined;
}

function experimentsOn(workspaces: readonly Workspace[]): string {
  const on = workspaces
    .map((each) => ({
      id: each.id,
      on: (each.experiments ?? [])
        .filter((chosen) => chosen.on)
        .map((chosen) => chosen.experiment)
        .toSorted(),
    }))
    .toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return JSON.stringify(on);
}

function workspacesAnswered(
  { dependencies }: WorkspacesReach,
  rows: WorkspaceRows,
  experiments: ExperimentsAnswered,
  workspaces: readonly Workspace[],
) {
  return Effect.gen(function* () {
    const { tasks, kept } = dependencies;

    if (workspaces.length === 0) {
      tasks.draw({ workspacesStatus: TASKS_READ.FAILED });

      return yield* new LiveBroken({ reason: "the account holds no workspace" });
    }

    const view = tasks.view();
    const drawn = new Set(view.workspaces.map((each) => each.id));

    const installed = new Map(
      view.workspaces.map((each) => [each.id, JSON.stringify(each.githubInstallations ?? [])]),
    );

    const reinstalled = new Set(
      workspaces.flatMap((each) => {
        const was = installed.get(each.id);

        return was !== undefined && was !== JSON.stringify(each.githubInstallations ?? [])
          ? [each.id]
          : [];
      }),
    );

    const listed = new Set(workspaces.map((each) => each.id));
    const gone = new Set([...drawn].filter((id) => !listed.has(id)));

    if (gone.size > 0) yield* kept.clear;
    const open = tasks.openTaskLeaving();

    if (open.workspaceId !== undefined && gone.has(open.workspaceId)) yield* open.close;
    yield* rows.answer(workspaces);

    if (tasks.view().workspacesStatus !== TASKS_READ.READY) {
      tasks.draw({ workspacesStatus: TASKS_READ.READY });
    }

    if (reinstalled.size > 0) yield* tasks.repositoriesMovedIn(reinstalled);
    const was = experiments.last;
    experiments.last = experimentsOn(workspaces);

    if (was !== undefined && was !== experiments.last) yield* dependencies.modelsMoved;
  });
}

function workspacesFollowed(
  reach: WorkspacesReach,
  rows: () => WorkspaceRows,
  experiments: ExperimentsAnswered,
  workspacesFollow: FiberHandle.FiberHandle<void>,
) {
  const { dependencies, served, gate } = reach;
  const { client, tasks } = dependencies;

  return Effect.gen(function* () {
    const failed = tasks.view().workspacesStatus === TASKS_READ.FAILED;

    if (tasks.view().workspacesStatus !== TASKS_READ.READY) {
      tasks.draw({ workspacesStatus: TASKS_READ.READING });
    }

    const userId = dependencies.accountId();

    const seal = (poll: boolean, after?: string) =>
      userId === undefined
        ? Effect.succeed(LIVE_SIGNED_OUT)
        : served(
            client.workspaces.liveRead(WORKSPACES_READ, { userId }, poll ? { after } : undefined),
          );

    const attempt = Effect.gen(function* () {
      const sealed = yield* seal(false);

      if ("failure" in sealed) return yield* Effect.fail(sealed.failure);
      const moves = workspacesMoves({ poll: (after) => seal(true, after) }, sealed);

      const gone = yield* Stream.runForEach(moves, (workspaces) =>
        workspacesAnswered(reach, rows(), experiments, workspaces),
      ).pipe(
        Effect.as(false),
        Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
      );

      return yield* Effect.fail(gone ? LIVE_SIGNED_OUT.failure : WORKSPACE_CALL_FAILURE.UNANSWERED);
    });

    const retried = attempt.pipe(
      Effect.retry({
        schedule: FOLLOW_BACKOFF,
        while: (why) => why !== LIVE_SIGNED_OUT.failure && gate(),
      }),
      Effect.ignore,
    );

    yield* FiberHandle.run(workspacesFollow, retried, { onlyIfMissing: !failed });
  });
}

function workspaceList(reach: WorkspacesReach) {
  return Effect.gen(function* () {
    const { dependencies } = reach;
    const { tasks } = dependencies;
    const photos = yield* workspacePhotos(reach);
    const workspacesFollow = yield* FiberHandle.make<void>();

    const openWorkspaces = Effect.gen(function* () {
      const scope = yield* Scope.make();

      const rows = yield* Scope.provide(scope)(
        workspaceRows({
          pool: dependencies.pool,
          draw: (workspaces) =>
            Effect.all(
              [
                Effect.sync(() => tasks.draw({ workspaces })),
                dependencies.workspacesDrawn ?? Effect.void,
                photos.photosListed,
              ],
              { discard: true },
            ),
        }),
      );

      return { scope, rows };
    });

    let list = yield* openWorkspaces;
    yield* Effect.addFinalizer(() => Scope.close(list.scope, Exit.void));

    const experiments: ExperimentsAnswered = { last: undefined };
    const followed = workspacesFollowed(reach, () => list.rows, experiments, workspacesFollow);

    const standOnLocal = Effect.gen(function* () {
      if (tasks.view().workspacesStatus === TASKS_READ.READY) return;
      yield* Scope.close(list.scope, Exit.void);
      list = yield* openWorkspaces;

      if (list.rows.loaded) tasks.draw({ workspacesStatus: TASKS_READ.READY });
    });

    return {
      rows: () => list.rows,
      followed,
      standOnLocal,
      photosListed: photos.photosListed,
      photosReset: photos.reset,
      reset: Effect.gen(function* () {
        yield* FiberHandle.clear(workspacesFollow);
        experiments.last = undefined;
        yield* Scope.close(list.scope, Exit.void);
        list = yield* openWorkspaces;
      }),
    };
  });
}

function workspacePeople(reach: WorkspacesReach) {
  return Effect.gen(function* () {
    const { dependencies, gate } = reach;
    const { kernel, client } = dependencies;

    const membersReads = yield* workspaceMembersReads({
      gate,
      seal: (workspaceId) =>
        workspaceSeal(reach, (userId, poll, after, sync) =>
          client.workspaces.liveRead(
            WORKSPACE_MEMBERS_READ,
            { userId, workspaceId, ...(sync === undefined ? undefined : { sync }) },
            poll ? { after } : undefined,
          ),
        ),
      tell: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_MEMBERS_FOLLOW),
      pool: dependencies.pool,
      instant: (workspaceId) => dependencies.instant?.(workspaceId) === true,
    });

    const invitationsReads = yield* workspaceInvitationsReads({
      gate,
      seal: (workspaceId) =>
        workspaceSeal(reach, (userId, poll, after) =>
          client.workspaces.liveRead(
            WORKSPACE_INVITATIONS_READ,
            { userId, workspaceId },
            poll ? { after } : undefined,
          ),
        ),
      tell: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_INVITATIONS_FOLLOW),
      pool: dependencies.pool,
    });

    return { membersReads, invitationsReads };
  });
}

function workspaceTokenRepositories({ dependencies, served, gate }: WorkspacesReach) {
  return Effect.gen(function* () {
    const { kernel, client, tasks } = dependencies;
    let tokenRepositoriesFetched: AppTokenRepositories = NO_KEYS_HELD;

    const toldTokenRepositories = liveTold(
      kernel.emit,
      WORKSPACE_FOLLOWS.WORKSPACE_TOKEN_REPOSITORIES_FOLLOW,
    );

    const tellTokenRepositories = (): void =>
      toldTokenRepositories(tokenRepositoryWritten.drawn(tokenRepositoriesFetched));

    const tokenRepositories = yield* heldFetch<typeof LIVE_READ.TOKEN_REPOSITORIES, string>({
      kept: keptWorkspaceRead(
        dependencies,
        "tokenRepositories",
        Schema.Array(workspaceTokenRepositorySchema),
        (repositories: readonly WorkspaceTokenRepository[]) => repositories,
        (kept): readonly WorkspaceTokenRepository[] => kept,
      ),
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate,
      focus: dependencies.focus,
      fetch: (workspaceId) =>
        Effect.flatMap(served(client.workspaces.tokenRepositories(workspaceId)), (listed) =>
          listed.ok ? Effect.succeed(Option.some(listed.answer)) : unfetched(listed.cause),
        ),
      tell: (held: AppTokenRepositories) => {
        tokenRepositoriesFetched = held;
        tellTokenRepositories();
      },
    });

    const tokenRepositoryWritten: TokenRepositoryWrites = yield* tokenRepositoryWrites({
      pool: dependencies.pool,
      fetched: () => tokenRepositoriesFetched,
      tell: Effect.sync(() => tellTokenRepositories()),
      answered: (workspaceId, repositories) =>
        Effect.andThen(
          tokenRepositories.answered(workspaceId, repositories),
          tasks.repositoriesMovedIn(new Set([workspaceId])),
        ),
    });

    const tokenRepositorySet = tokenRepositoryWritten.set<TasksWorkspaceTokenRepositoriesAnswer>(
      ({ workspaceId, repository, added }) =>
        gate()
          ? Effect.gen(function* () {
              const changed = yield* served(
                client.workspaces.setTokenRepository(workspaceId, repository, added),
              );

              if (!changed.ok) {
                return {
                  refused: {
                    failure: changed.failure,
                  },
                };
              }

              return {
                answer: {
                  repositories: changed.answer,
                },
                repositories: changed.answer,
              };
            })
          : Effect.succeed({
              refused: WORKSPACE_UNANSWERED,
            }),
      WORKSPACE_UNANSWERED,
    );

    return { tokenRepositories, tokenRepositoryWritten, tokenRepositorySet };
  });
}

function workspaceIntegrations({ dependencies, served, gate }: WorkspacesReach) {
  return Effect.gen(function* () {
    const { kernel, client } = dependencies;

    const slackChannels = yield* heldFetch<typeof LIVE_READ.SLACK_CHANNELS, string>({
      // Note that the team's channels, private ones among them, are answered only to an owner or admin, so a copy is let go the moment the service refuses the reader (`refuses`), as billing's is.
      kept: keptWorkspaceRead(
        dependencies,
        "slack-channels",
        Schema.Array(slackListedChannelSchema),
        (channels: readonly SlackListedChannel[]) => channels,
        (kept): readonly SlackListedChannel[] => kept,
      ),
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate,
      focus: dependencies.focus,
      fetch: (workspaceId) =>
        gate()
          ? Effect.flatMap(served(client.workspaces.slackBot(workspaceId)), (read) => {
              if (!read.ok) {
                return dependencies.instant?.(workspaceId) === true
                  ? Effect.fail(slackRefused(read.failure, read.cause))
                  : Effect.succeed(Option.none());
              }

              if (read.answer.team === undefined) return Effect.succeed(Option.some([]));

              // Note that the service answers the team without its channels to a member no longer its owner or admin, which under Instant surfaces lets the kept copy go as a refusal does, rather than standing as a Slack outage would.
              if (
                read.answer.channels === undefined &&
                dependencies.instant?.(workspaceId) === true &&
                notManaged(dependencies, workspaceId)
              ) {
                return Effect.fail(slackRefused(WORKSPACE_CALL_FAILURE.NOT_PERMITTED, undefined));
              }

              return Effect.succeed(
                Option.fromNullishOr(read.answer.channels).pipe(
                  Option.map((channels) => channels.map(listedChannel)),
                ),
              );
            })
          : Effect.succeed(Option.none()),
      refuses: (cause) => cause.refusal !== undefined && SLACK_DENIED.has(cause.refusal),
      tell: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_SLACK_CHANNELS_FOLLOW),
    });

    const integrations = yield* heldWorkspaceIntegrations({
      seal: (workspaceId, userId, poll, after) =>
        gate()
          ? Effect.map(
              served(
                client.workspaces.liveRead(
                  WORKSPACE_INTEGRATIONS_READ,
                  { userId, workspaceId },
                  poll ? { after } : undefined,
                ),
              ),
              (sealed) => {
                if (!isFailed(sealed)) return sealed;

                return {
                  failure: sealed.failure,
                  ...("cause" in sealed && { cause: sealed.cause }),
                  gone:
                    sealed.failure === LIVE_SIGNED_OUT.failure ||
                    sealed.failure === WORKSPACE_CALL_FAILURE.NOT_FOUND,
                };
              },
            )
          : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
      accountId: dependencies.accountId,
      gate,
      pool: dependencies.pool,
      slackMoved: (workspaceId) => slackChannels.wake((held) => held === workspaceId),
      tell: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_INTEGRATIONS_FOLLOW),
      held: dependencies.held,
      instant: dependencies.instant,
    });

    return { slackChannels, integrations };
  });
}

function githubStanding({ dependencies, served, gate }: WorkspacesReach) {
  return Effect.gen(function* () {
    const { client, tasks } = dependencies;
    let githubAskedAt: number | undefined;
    let githubRead = 0;

    const readGithub = Effect.gen(function* () {
      githubRead += 1;
      const read = githubRead;
      githubAskedAt = yield* Clock.currentTimeMillis;
      const status = yield* served(client.github.status());

      if (read === githubRead && !("failure" in status)) tasks.draw({ github: status });
    });

    const readGithubWhenStale = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;

      const fresh =
        githubAskedAt !== undefined && now - githubAskedAt < Duration.toMillis(GITHUB_READ_EVERY);

      if (!fresh) yield* readGithub;
    });

    const githubOpened = yield* FiberHandle.make<void>();

    const acts: Pick<HostActTable<typeof TASKS_ACTS>, "GITHUB_CONNECT" | "GITHUB_DISCONNECT"> = {
      GITHUB_CONNECT: () =>
        Effect.gen(function* () {
          if (!gate()) return GITHUB_PAGE_UNANSWERED;
          const page = yield* served(client.github.connect());
          githubAskedAt = undefined;

          return "failure" in page ? GITHUB_PAGE_UNANSWERED : { url: page.url };
        }),
      GITHUB_DISCONNECT: () =>
        Effect.gen(function* () {
          if (!gate()) return yield* new ActRefused({});
          const disconnected = yield* served(client.github.disconnect());
          githubAskedAt = undefined;
          yield* dependencies.githubMoved;

          if ("failure" in disconnected) {
            return yield* new ActRefused(
              disconnected.failure === GITHUB_DISCONNECT_FAILURE.NOT_PERMITTED
                ? { sentence: GITHUB_LAST_SIGN_IN_REFUSAL }
                : {},
            );
          }

          githubRead += 1;
          tasks.draw({ github: disconnected });
        }),
    };

    return {
      readGithubWhenStale,
      acts,
      opened: FiberHandle.run(githubOpened, readGithubWhenStale, { onlyIfMissing: true }),
      reset: Effect.gen(function* () {
        yield* FiberHandle.clear(githubOpened);
      }),
      forgotten: Effect.sync(() => {
        githubAskedAt = undefined;
        githubRead += 1;
      }),
    };
  });
}

function adminActs({
  dependencies,
  served,
  gate,
}: WorkspacesReach): Pick<HostActTable<typeof TASKS_ACTS>, "ADMIN_READ" | "ADMIN_FAVORITE"> {
  const { client } = dependencies;

  return {
    ADMIN_READ: (read) =>
      gate() ? served(client.admin.read(read)) : Effect.succeed({ refused: ADMIN_UNANSWERED }),
    ADMIN_FAVORITE: (read) =>
      gate() ? served(client.admin.favorite(read.id, read.favorite)) : Effect.succeed(false),
  };
}

interface WorkspaceParts {
  readonly list: Effect.Success<ReturnType<typeof workspaceList>>;
  readonly people: Effect.Success<ReturnType<typeof workspacePeople>>;
  readonly tokens: Effect.Success<ReturnType<typeof workspaceTokenRepositories>>;
  readonly integrated: Effect.Success<ReturnType<typeof workspaceIntegrations>>;
  readonly sandbox: Effect.Success<ReturnType<typeof workspaceSandboxPart>>;
  readonly environment: Effect.Success<ReturnType<typeof workspaceEnvironment>>;
  readonly personMachines: Effect.Success<ReturnType<typeof workspacePersonMachines>>;
  readonly billing: Effect.Success<ReturnType<typeof workspaceBilling>>;
  readonly billingUsage: Effect.Success<ReturnType<typeof workspaceBillingUsage>>;
}

function workspaceWritten(
  { served, gate }: WorkspacesReach,
  call: Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient>,
): Effect.Effect<WorkspaceWritten<TasksWorkspaceAnswer>> {
  if (!gate()) {
    return Effect.succeed({ refused: WORKSPACE_UNANSWERED });
  }

  return Effect.map(served(call), (written) =>
    written.ok
      ? {
          answer: { workspace: written.answer },
          workspace: written.answer,
        }
      : { refused: { failure: written.failure } },
  );
}

function memberWritten(
  { served, gate }: WorkspacesReach,
  call: Effect.Effect<
    WorkspaceCallResult<readonly WorkspaceMember[]>,
    never,
    HttpClient.HttpClient
  >,
  userIds: readonly string[],
): Effect.Effect<MemberWritten<TasksWorkspaceMembersAnswer>> {
  if (!gate()) {
    return Effect.succeed({
      refused: WORKSPACE_UNANSWERED,
    });
  }

  return Effect.map(served(call), (written) =>
    written.ok
      ? {
          answer: { members: written.answer },
          moved: membersMoved(written.answer, userIds),
        }
      : { refused: { failure: written.failure } },
  );
}

function workspaceRowActs(
  reach: WorkspacesReach,
  { list, people }: WorkspaceParts,
): Pick<
  HostActTable<typeof WORKSPACE_ACTS>,
  | "WORKSPACE_CREATE"
  | "WORKSPACE_RENAME"
  | "WORKSPACE_SLUG_SET"
  | "WORKSPACE_EXPERIMENT_SET"
  | "WORKSPACE_PHOTO_SET"
  | "WORKSPACE_TRANSFER"
  | "WORKSPACE_LEAVE"
  | "WORKSPACE_DELETE"
> {
  const { dependencies, served, gate } = reach;
  const { client } = dependencies;

  const workspaceRenamed = workspaceWrite<
    TasksWorkspaceRenameParams & AskedOver,
    TasksWorkspaceAnswer
  >({
    workspaceId: ({ workspaceId }) => workspaceId,
    change:
      ({ name }) =>
      (row) => ({ ...row, name }),
    send: ({ workspaceId, name }) =>
      workspaceWritten(reach, client.workspaces.rename(workspaceId, name)),
    unsent: WORKSPACE_UNANSWERED,
  });

  const workspaceSlugSet = workspaceWrite<
    TasksWorkspaceSlugSetParams & AskedOver,
    TasksWorkspaceAnswer
  >({
    workspaceId: ({ workspaceId }) => workspaceId,
    change:
      ({ slug }) =>
      (row) => ({ ...row, slug }),
    send: ({ workspaceId, slug }) =>
      workspaceWritten(reach, client.workspaces.setSlug(workspaceId, slug)),
    unsent: WORKSPACE_UNANSWERED,
  });

  const workspaceExperimentSet = workspaceWrite<
    TasksWorkspaceExperimentSetParams & AskedOver,
    TasksWorkspaceAnswer
  >({
    workspaceId: ({ workspaceId }) => workspaceId,
    change:
      ({ experiment, on }) =>
      (row) => {
        const member = dependencies.member();
        const changedBy = member === undefined ? null : { id: member.userId, name: member.name };
        const chosen = { experiment, on, changedBy, changedAt: dependencies.kernel.now() };
        const others = (row.experiments ?? []).filter((each) => each.experiment !== experiment);

        return {
          ...row,
          experiments: [...others, chosen].toSorted((a, b) =>
            a.experiment < b.experiment ? -1 : a.experiment > b.experiment ? 1 : 0,
          ),
        };
      },
    send: ({ workspaceId, experiment, on }) =>
      Effect.tap(
        workspaceWritten(reach, client.workspaces.setExperiment(workspaceId, experiment, on)),
        (written) =>
          Effect.sync(() => {
            if (!("workspace" in written) || !isExperiment(experiment)) return;
            dependencies.recordProductEvent(PRODUCT_EVENT.EXPERIMENT_TOGGLE, {
              experiment: EXPERIMENT_COUNTED_AS[experiment],
              setting_value: on ? PRODUCT_SETTING_VALUE.ON : PRODUCT_SETTING_VALUE.OFF,
              experiment_scope: EXPERIMENT_SCOPE_COUNTED_AS[experimentScope(experiment)],
            });
          }),
      ),
    unsent: WORKSPACE_UNANSWERED,
  });

  return {
    WORKSPACE_CREATE: ({ name }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const made = yield* served(client.workspaces.create(name));

        return yield* workspaceAnswered("workspace")(
          made.ok ? { workspace: made.answer } : { failure: made.failure },
        );
      }),
    WORKSPACE_RENAME: declaredWrite(dependencies.pool, workspaceRenamed, {
      read: (rename: TasksWorkspaceRenameParams) =>
        Effect.succeed({ ...rename, rows: list.rows() }),
      answered: workspaceAnswered("workspace"),
    }),
    WORKSPACE_SLUG_SET: declaredWrite(dependencies.pool, workspaceSlugSet, {
      read: (slugSet: TasksWorkspaceSlugSetParams) =>
        Effect.succeed({ ...slugSet, rows: list.rows() }),
      answered: workspaceAnswered("workspace"),
    }),
    WORKSPACE_EXPERIMENT_SET: declaredWrite(dependencies.pool, workspaceExperimentSet, {
      read: (set: TasksWorkspaceExperimentSetParams) =>
        Effect.succeed({ ...set, rows: list.rows() }),
      answered: workspaceAnswered("workspace"),
    }),
    WORKSPACE_PHOTO_SET: ({ workspaceId, photo }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const written = yield* served(client.workspaces.setPhoto(workspaceId, photo));

        if (!written.ok) return yield* workspaceRefused(written.failure);
        yield* list.rows().answered(written.answer);

        return written.answer;
      }),
    WORKSPACE_TRANSFER: ({ workspaceId, userId }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const handedOver = yield* served(client.workspaces.transfer(workspaceId, userId));

        if (!handedOver.ok) return yield* workspaceRefused(handedOver.failure);
        yield* people.membersReads.moved(
          workspaceId,
          membersMoved(handedOver.answer, [userId, dependencies.accountId()]),
        );

        return handedOver.answer;
      }),
    WORKSPACE_LEAVE: ({ workspaceId }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const open = dependencies.tasks.openTaskLeaving();

        const leave = Effect.tap(client.workspaces.leave(workspaceId), (answer) =>
          answer.ok && open.workspaceId === workspaceId ? open.close : Effect.void,
        );

        const left = yield* served(leave);

        if (!left.ok) return yield* workspaceRefused(left.failure);
        const readerId = dependencies.accountId();

        if (readerId !== undefined) {
          yield* people.membersReads.moved(workspaceId, [{ userId: readerId, gone: true }]);
        }
      }),
    WORKSPACE_DELETE: ({ workspaceId, ifAlone }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const open = dependencies.tasks.openTaskLeaving();

        const remove = Effect.tap(client.workspaces.delete(workspaceId, ifAlone), (answer) =>
          answer.ok && open.workspaceId === workspaceId ? open.close : Effect.void,
        );

        const deleted = yield* served(remove);

        if (!deleted.ok) return yield* workspaceRefused(deleted.failure);
      }),
  };
}

function workspacePeopleActs(
  reach: WorkspacesReach,
  { people }: WorkspaceParts,
): Pick<
  HostActTable<typeof WORKSPACE_ACTS>,
  | "WORKSPACE_MEMBER_REMOVE"
  | "WORKSPACE_MEMBER_ROLE"
  | "WORKSPACE_INVITE"
  | "WORKSPACE_INVITATION_CANCEL"
> {
  const { dependencies, served, gate } = reach;
  const { client } = dependencies;
  const { membersReads, invitationsReads } = people;

  const memberRoleChanged = membersReads.write<
    TasksWorkspaceMemberRoleParams,
    TasksWorkspaceMembersAnswer
  >({
    workspaceId: ({ workspaceId }) => workspaceId,
    moves: ({ userId, role }) => [{ userId, role }],
    send: ({ workspaceId, userId, role }) =>
      memberWritten(reach, client.workspaces.changeRole(workspaceId, userId, role), [userId]),
  });

  const memberRemoved = membersReads.write<
    TasksWorkspaceMemberRemoveParams,
    TasksWorkspaceMembersAnswer
  >({
    workspaceId: ({ workspaceId }) => workspaceId,
    moves: ({ userId }) => [{ userId, gone: true }],
    send: ({ workspaceId, userId }) =>
      memberWritten(reach, client.workspaces.removeMember(workspaceId, userId), [userId]),
  });

  const invitationCanceled = invitationsReads.cancel<TasksWorkspaceInvitationsAnswer>(
    ({ workspaceId, invitationId }) =>
      gate()
        ? Effect.map(
            served(client.workspaces.cancelInvitation(workspaceId, invitationId)),
            (pending) =>
              pending.ok
                ? {
                    answer: { invitations: pending.answer },
                  }
                : { refused: { failure: pending.failure } },
          )
        : Effect.succeed({ refused: WORKSPACE_UNANSWERED }),
  );

  const invited = invitationsReads.invite<
    { readonly invitation: WorkspaceInvitation } | { readonly failure: WorkspaceCallFailure }
  >(({ workspaceId, email, role }) =>
    gate()
      ? Effect.map(served(client.workspaces.invite(workspaceId, email, role)), (made) =>
          made.ok
            ? { answer: { invitation: made.answer }, made: made.answer }
            : { refused: { failure: made.failure } },
        )
      : Effect.succeed({ refused: WORKSPACE_UNANSWERED }),
  );

  // Note that the pending invitation is drawn under an id minted as it is asked, and the instant it was asked, which its expiry is drawn from.
  const invitedAtOnce = declaredWrite(dependencies.pool, invited, {
    read: (invite: TasksWorkspaceInviteParams) =>
      Effect.sync(() => ({
        ...invite,
        drawnId: dependencies.kernel.createId(),
        askedAt: dependencies.kernel.now(),
      })),
    answered: workspaceAnswered("invitation"),
  });

  return {
    WORKSPACE_MEMBER_REMOVE: declaredWrite(dependencies.pool, memberRemoved, {
      answered: workspaceAnswered("members"),
    }),
    WORKSPACE_MEMBER_ROLE: declaredWrite(dependencies.pool, memberRoleChanged, {
      answered: workspaceAnswered("members"),
    }),
    WORKSPACE_INVITE: (invite) =>
      Effect.suspend(() =>
        instantIn(dependencies, invite.workspaceId)
          ? invitedAtOnce(invite)
          : Effect.gen(function* () {
              const { workspaceId, email, role } = invite;

              if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
              const made = yield* served(client.workspaces.invite(workspaceId, email, role));

              if (!made.ok) return yield* workspaceRefused(made.failure);
              yield* invitationsReads.made(workspaceId, made.answer);

              return made.answer;
            }),
      ),
    WORKSPACE_INVITATION_CANCEL: declaredWrite(dependencies.pool, invitationCanceled, {
      answered: workspaceAnswered("invitations"),
    }),
  };
}

function workspaceConnectionActs(
  { dependencies, served, gate }: WorkspacesReach,
  { integrated }: WorkspaceParts,
): Pick<
  HostActTable<typeof WORKSPACE_ACTS>,
  | "WORKSPACE_GITHUB_CONNECT"
  | "WORKSPACE_GITHUB_DISCONNECT"
  | "WORKSPACE_SENTRY_INSTALL"
  | "WORKSPACE_SENTRY_DISCONNECT"
  | "WORKSPACE_SLACK_BOT_CONNECT"
  | "WORKSPACE_SLACK_BOT_INSTALL"
  | "WORKSPACE_SLACK_BOT_DISCONNECT"
> {
  const { client } = dependencies;

  return {
    WORKSPACE_GITHUB_CONNECT: ({ workspaceId }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const begun = yield* served(client.workspaces.githubConnect(workspaceId));

        if (!begun.ok) return yield* workspaceRefused(begun.failure);

        return begun.answer;
      }),
    WORKSPACE_GITHUB_DISCONNECT: ({ workspaceId }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const disconnected = yield* served(client.workspaces.githubDisconnect(workspaceId));

        if (!disconnected.ok) return yield* workspaceRefused(disconnected.failure);
      }),
    WORKSPACE_SENTRY_INSTALL: ({ workspaceId }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const begun = yield* served(client.workspaces.sentryInstall(workspaceId));

        if (!begun.ok) return yield* workspaceRefused(begun.failure);

        return begun.answer;
      }),
    WORKSPACE_SENTRY_DISCONNECT: declaredWrite(
      dependencies.pool,
      sentryDisconnect(({ workspaceId, installationId }) =>
        gate()
          ? Effect.map(
              served(client.workspaces.sentryDisconnect(workspaceId, installationId)),
              (sentry): TasksWorkspaceSentryAnswer =>
                sentry.ok ? { sentry: sentry.answer } : { failure: sentry.failure },
            )
          : Effect.succeed(WORKSPACE_UNANSWERED),
      ),
      { answered: workspaceAnswered("sentry") },
    ),
    WORKSPACE_SLACK_BOT_CONNECT: ({ workspaceId }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const connected = yield* served(client.workspaces.slackBotConnect(workspaceId));

        if (connected.ok)
          yield* integrated.integrations.confirmed(workspaceId, connected.answer.txid);

        return yield* workspaceAnswered("slackBot")(slackBotAnswered(slackBotOf(connected)));
      }),
    WORKSPACE_SLACK_BOT_INSTALL: ({ workspaceId }) =>
      Effect.gen(function* () {
        if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
        const begun = yield* served(client.workspaces.slackBotInstall(workspaceId));

        if (!begun.ok) return yield* workspaceRefused(begun.failure);

        return begun.answer;
      }),
    WORKSPACE_SLACK_BOT_DISCONNECT: declaredWrite(
      dependencies.pool,
      slackBotDisconnect(({ workspaceId }) =>
        gate()
          ? Effect.map(served(client.workspaces.slackBotDisconnect(workspaceId)), slackBotOf)
          : Effect.succeed(WORKSPACE_UNANSWERED),
      ),
      { answered: workspaceAnswered("slackBot") },
    ),
  };
}

function workspaceSettingActs(
  { dependencies, served, gate }: WorkspacesReach,
  { integrated, tokens }: WorkspaceParts,
): Pick<
  HostActTable<typeof WORKSPACE_ACTS>,
  | "WORKSPACE_SLACK_BOT_NOTIFICATIONS"
  | "WORKSPACE_SLACK_BOT_REPOSITORY"
  | "WORKSPACE_SLACK_BOT_CHANNEL"
  | "WORKSPACE_TOKEN_REPOSITORY_SET"
  | "WORKSPACE_APP_REPOSITORY_SET"
> {
  const { client } = dependencies;
  const { slackChannels } = integrated;

  return {
    WORKSPACE_SLACK_BOT_NOTIFICATIONS: declaredWrite(
      dependencies.pool,
      slackNotificationsWritten(
        (write) =>
          gate()
            ? Effect.map(
                served(
                  client.workspaces.slackBotNotifications(write.workspaceId, write.notifications),
                ),
                slackBotOf,
              )
            : Effect.succeed(WORKSPACE_UNANSWERED),
        dependencies.accountId,
      ),
      { answered: workspaceAnswered("slackBot") },
    ),
    WORKSPACE_SLACK_BOT_REPOSITORY: declaredWrite(
      dependencies.pool,
      slackBotRepository((repository) =>
        gate()
          ? Effect.map(served(client.workspaces.slackBotRepository(repository)), slackBotOf)
          : Effect.succeed(WORKSPACE_UNANSWERED),
      ),
      { answered: workspaceAnswered("slackBot") },
    ),
    WORKSPACE_SLACK_BOT_CHANNEL: declaredWrite(
      dependencies.pool,
      slackBotChannel(
        (channel) =>
          gate()
            ? Effect.map(served(client.workspaces.slackBotChannel(channel)), slackBotOf)
            : Effect.succeed(WORKSPACE_UNANSWERED),
        ({ workspaceId }, answer) => {
          if (!("slackBot" in answer)) return Effect.void;
          const { channels } = answer.slackBot;

          return channels === undefined
            ? slackChannels.wake((held) => held === workspaceId)
            : slackChannels.answered(workspaceId, channels.map(listedChannel));
        },
      ),
      { answered: workspaceAnswered("slackBot") },
    ),
    WORKSPACE_TOKEN_REPOSITORY_SET: declaredWrite(dependencies.pool, tokens.tokenRepositorySet, {
      read: (set: TasksWorkspaceTokenRepositorySetParams) =>
        Effect.map(Clock.currentTimeMillis, (addedAt) => ({
          ...set,
          addedBy: dependencies.accountId() ?? "",
          addedAt,
          session: tokens.tokenRepositoryWritten.session(),
        })),
      answered: workspaceAnswered("repositories"),
    }),
    WORKSPACE_APP_REPOSITORY_SET: declaredWrite(
      dependencies.pool,
      dependencies.tasks.appRepositoryWritten.set<TasksWorkspaceAppRepositoryAnswer>(
        ({ workspaceId, repository, checked }) =>
          gate()
            ? Effect.map(
                served(client.workspaces.setAppRepository(workspaceId, repository, checked)),
                (changed) =>
                  changed.ok
                    ? { answer: { listing: changed.answer }, listing: changed.answer }
                    : { refused: { failure: changed.failure } },
              )
            : Effect.succeed({ refused: WORKSPACE_UNANSWERED }),
        WORKSPACE_UNANSWERED,
      ),
      {
        read: (set: TasksWorkspaceAppRepositorySetParams) =>
          Effect.sync(() => ({
            ...set,
            session: dependencies.tasks.appRepositoryWritten.session(),
          })),
        answered: workspaceAnswered("listing"),
      },
    ),
  };
}

function workspaceAsked<Answer>(
  { served, gate }: WorkspacesReach,
  call: Effect.Effect<WorkspaceCallResult<Answer>, never, HttpClient.HttpClient>,
): Effect.Effect<Answer, ActRefused> {
  return Effect.gen(function* () {
    if (!gate()) return yield* workspaceRefused(WORKSPACE_UNANSWERED.failure);
    const asked = yield* served(call);

    if (!asked.ok) return yield* workspaceRefused(asked.failure, asked.cause);

    return asked.answer;
  });
}

/** Each workspace's environment variables the windows hold, followed and kept behind Instant surfaces. */
function workspaceEnvironment(reach: WorkspacesReach) {
  const { dependencies, gate } = reach;
  const { kernel, client } = dependencies;

  return workspaceEnvironmentReads({
    gate,
    seal: (workspaceId) =>
      workspaceSeal(reach, (userId, poll, after) =>
        client.workspaces.liveRead(
          WORKSPACE_ENVIRONMENT_READ,
          { userId, workspaceId },
          poll ? { after } : undefined,
        ),
      ),
    tell: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_ENVIRONMENT_FOLLOW),
    pool: dependencies.pool,
    held: dependencies.held,
    instant: dependencies.instant,
  });
}

/** A variables write's answer as the pool reads it: the variables as the service then held them, or the call's refusal. */
function environmentWritten(
  result: WorkspaceCallResult<WorkspaceEnvironmentAnswer>,
): EnvironmentWritten<WorkspaceCallResult<WorkspaceEnvironmentAnswer>> {
  return result.ok ? { answer: result, environment: result.answer } : { refused: result };
}

/** The window's answer of a variables write drawn at once: the variables as the service held them, or its refusal in the app's words. */
function environmentAnswered(
  result: WorkspaceCallResult<WorkspaceEnvironmentAnswer>,
): Effect.Effect<WorkspaceEnvironmentAnswer, ActRefused> {
  return result.ok ? Effect.succeed(result.answer) : workspaceRefused(result.failure, result.cause);
}

/**
 * The environment's acts. Behind Instant surfaces in the workspace, a save
 * and a delete are pool writes drawn over its followed variables at once
 * and taken back on a refusal (`workspaceEnvironmentReads`); otherwise each
 * waits on the service as it always did.
 */
function workspaceEnvironmentActs(
  reach: WorkspacesReach,
  { environment }: WorkspaceParts,
): Pick<
  HostActTable<typeof WORKSPACE_ACTS>,
  | "WORKSPACE_ENVIRONMENT_LIST"
  | "WORKSPACE_ENVIRONMENT_PUT"
  | "WORKSPACE_ENVIRONMENT_SAVE"
  | "WORKSPACE_ENVIRONMENT_DELETE"
> {
  const { dependencies, served, gate } = reach;
  const { client } = dependencies;
  const instant = (workspaceId: string) => dependencies.instant?.(workspaceId) === true;

  const sent = (
    call: Effect.Effect<
      WorkspaceCallResult<WorkspaceEnvironmentAnswer>,
      never,
      HttpClient.HttpClient
    >,
  ) =>
    gate()
      ? Effect.map(served(call), environmentWritten)
      : Effect.succeed(environmentWritten({ ok: false, failure: WORKSPACE_UNANSWERED.failure }));

  // Note that who saves is read as it is asked, so the variables drawn at once name them as the service will.
  const savedAtOnce = declaredWrite(
    dependencies.pool,
    environment.saved((request) => sent(client.workspaces.saveVariables(request))),
    {
      read: (request: WorkspaceVariablesSaveRequest) =>
        Effect.sync(() => ({
          ...request,
          askedAt: dependencies.kernel.now(),
          by: dependencies.member(),
        })),
      answered: environmentAnswered,
    },
  );

  const deletedAtOnce = declaredWrite(
    dependencies.pool,
    environment.deleted(({ workspaceId, name }) =>
      sent(client.workspaces.deleteVariable(workspaceId, name)),
    ),
    { answered: environmentAnswered },
  );

  return {
    WORKSPACE_ENVIRONMENT_LIST: ({ workspaceId }) =>
      workspaceAsked(reach, client.workspaces.environment(workspaceId)),
    WORKSPACE_ENVIRONMENT_PUT: ({ workspaceId, name, value }) =>
      workspaceAsked(reach, client.workspaces.putVariable(workspaceId, name, value)),
    WORKSPACE_ENVIRONMENT_SAVE: (request) =>
      Effect.suspend(() =>
        instant(request.workspaceId)
          ? savedAtOnce(request)
          : workspaceAsked(reach, client.workspaces.saveVariables(request)),
      ),
    WORKSPACE_ENVIRONMENT_DELETE: (asked) =>
      Effect.suspend(() =>
        instant(asked.workspaceId)
          ? deletedAtOnce(asked)
          : workspaceAsked(reach, client.workspaces.deleteVariable(asked.workspaceId, asked.name)),
      ),
  };
}

function workspaceMachinesActs(
  reach: WorkspacesReach,
): Pick<HostActTable<typeof WORKSPACE_ACTS>, "WORKSPACE_MACHINES_READ"> {
  const { client } = reach.dependencies;

  return {
    WORKSPACE_MACHINES_READ: ({ workspaceId, userId }) =>
      workspaceAsked(reach, client.workspaces.machines(workspaceId, userId)),
  };
}

/** How often a member's machines are asked again while their page holds them, since where each stands moves by the minute. */
const PERSON_MACHINES_EVERY = Duration.seconds(30);

/**
 * Each member's machines a person page holds under Instant surfaces, by the
 * workspace and the member: asked as a window holds them and every half
 * minute while one does, on the read the page asked before, so they are
 * shown to no one it would not show them to; and kept across a launch by
 * the account reading them, behind the experiment in their workspace.
 */
function workspacePersonMachines({ dependencies, served, gate }: WorkspacesReach) {
  const { kernel, client } = dependencies;

  return heldFetch<typeof LIVE_READ.PERSON_MACHINES, PersonMachinesKey>({
    kept: keptPersonMachines({
      store: dependencies.held,
      instantIn: (workspaceId) => dependencies.instant?.(workspaceId) === true,
      readerId: dependencies.accountId,
    }),
    empty: NO_KEYS_HELD,
    path: ({ workspaceId, userId }) => [workspaceId, userId],
    gate,
    focus: dependencies.focus,
    every: PERSON_MACHINES_EVERY,
    fetch: ({ workspaceId, userId }) =>
      Effect.flatMap(served(client.workspaces.machines(workspaceId, userId)), (read) =>
        read.ok ? Effect.succeed(Option.some(read.answer.machines)) : unfetched(read.cause),
      ),
    refuses: (cause) => cause.refusal === HOSTED_API_ERROR.NOT_FOUND,
    tell: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_PERSON_MACHINES_FOLLOW),
  });
}

/** The refusals that say the reader may no longer read a workspace's billing: no longer its owner or admin, or the workspace gone. */
const BILLING_DENIED: ReadonlySet<string> = new Set([
  WORKSPACE_CALL_FAILURE.NOT_PERMITTED,
  WORKSPACE_CALL_FAILURE.NOT_FOUND,
]);

/** How many workspaces' billing a device keeps for each account, the oldest kept let go first. */
const KEPT_BILLING = 16;

/**
 * Each workspace's billing that Settings › Billing or its door holds under
 * Instant surfaces, by the workspace: asked as a window holds it and again
 * on every focus, since a member returns from Stripe's page to the window,
 * on the read the page asked before; and kept across a launch under the
 * account reading it and the workspace, behind the experiment in that
 * workspace. Note that what is kept is the status and the month's usage
 * alone, which carry no credential: Stripe's pages are opened by their own
 * acts, whose addresses are never held.
 */
function workspaceBilling({ dependencies, served, gate }: WorkspacesReach) {
  const { kernel, client, held: store, accountId } = dependencies;

  return heldFetch<typeof LIVE_READ.WORKSPACE_BILLING, string>({
    kept: gatedKept(
      store === undefined
        ? NOT_STORED
        : keptHeld(store, {
            read: "workspace-billing",
            version: 1,
            entries: KEPT_BILLING,
            keyOf: (workspaceId: string) => JSON.stringify([accountId() ?? "", workspaceId]),
            schema: billingStatusAnswerSchema,
            keptOf: (status: BillingStatusAnswer) => status,
            rowsOf: (status): BillingStatusAnswer => status,
          }),
      (workspaceId) => dependencies.instant?.(workspaceId) === true,
    ),
    empty: NO_KEYS_HELD,
    path: (workspaceId) => [workspaceId],
    gate,
    focus: dependencies.focus,
    // Note that a refusal that the reader may no longer read the workspace's billing fails with it named, so the status and its kept copy go at once rather than standing until the role read catches up.
    fetch: (workspaceId) =>
      Effect.flatMap(served(client.workspaces.billingStatus(workspaceId)), (read) => {
        if (read.ok) return Effect.succeed(Option.some(read.answer));

        return BILLING_DENIED.has(read.failure)
          ? Effect.fail({
              ...(read.cause ?? { _tag: FAILURE_FACT.HOSTED_REFUSED }),
              refusal: read.failure,
            })
          : unfetched(read.cause);
      }),
    refuses: (cause) => cause.refusal !== undefined && BILLING_DENIED.has(cause.refusal),
    tell: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_BILLING_FOLLOW),
  });
}

/**
 * A month of a workspace's usage as the reader may see it, where the
 * account's list says what they may: every member's days to an owner or
 * admin, and their own alone to any other member, as the service answers
 * it; none where the list does not hold the workspace, so nothing is kept
 * or laid back while the reader's role is unknown.
 */
function usageSeen(
  dependencies: WorkspacesDependencies,
  workspaceId: string,
  usage: BillingDailyUsageAnswer,
): BillingDailyUsageAnswer | undefined {
  const workspace = dependencies.tasks.view().workspaces.find((each) => each.id === workspaceId);
  const readerId = dependencies.accountId();

  if (workspace === undefined || readerId === undefined) return undefined;

  if (managesWorkspace(workspace)) return usage;

  return { ...usage, days: usage.days.filter((row) => row.userId === readerId) };
}

/**
 * Each workspace's usage this month by day and member that Settings ›
 * Billing holds under Instant surfaces, by the workspace: asked as a window
 * holds it and again on every focus, as the status beside it is, and kept
 * across a launch under the account reading it and the workspace, behind
 * the experiment in that workspace. Note that a copy is kept and laid back
 * only as the reader may see it now (`usageSeen`), so a reader no longer an
 * owner or admin never sees the days of others kept while they were; and a
 * refusal that they may no longer read it lets it go at once. Another month
 * the page's pop-up picks is read by its own act, as before.
 */
function workspaceBillingUsage({ dependencies, served, gate }: WorkspacesReach) {
  const { kernel, client, held: store, accountId } = dependencies;

  const stored =
    store === undefined
      ? NOT_STORED
      : keptHeld(store, {
          read: "workspace-billing-usage",
          version: 1,
          entries: KEPT_BILLING,
          keyOf: (workspaceId: string) => JSON.stringify([accountId() ?? "", workspaceId]),
          schema: billingDailyUsageAnswerSchema,
          keptOf: (usage: BillingDailyUsageAnswer) => usage,
          rowsOf: (usage): BillingDailyUsageAnswer => usage,
        });

  const seen: HeldKeeping<string, BillingDailyUsageAnswer> =
    "ephemeral" in stored
      ? stored
      : {
          ...stored,
          loaded: (workspaceId) =>
            Effect.map(stored.loaded(workspaceId), (usage) =>
              usage === undefined ? undefined : usageSeen(dependencies, workspaceId, usage),
            ),
          keep: (workspaceId, usage) =>
            Effect.suspend(() => {
              const kept = usageSeen(dependencies, workspaceId, usage);

              return kept === undefined ? Effect.void : stored.keep(workspaceId, kept);
            }),
        };

  return heldFetch<typeof LIVE_READ.WORKSPACE_BILLING_USAGE, string>({
    kept: gatedKept(seen, (workspaceId) => dependencies.instant?.(workspaceId) === true),
    empty: NO_KEYS_HELD,
    path: (workspaceId) => [workspaceId],
    gate,
    focus: dependencies.focus,
    fetch: (workspaceId) =>
      Effect.flatMap(served(client.workspaces.billingDaily(workspaceId, undefined)), (read) => {
        if (read.ok) return Effect.succeed(Option.some(read.answer));

        return BILLING_DENIED.has(read.failure)
          ? Effect.fail({
              ...(read.cause ?? { _tag: FAILURE_FACT.HOSTED_REFUSED }),
              refusal: read.failure,
            })
          : unfetched(read.cause);
      }),
    refuses: (cause) => cause.refusal !== undefined && BILLING_DENIED.has(cause.refusal),
    tell: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_BILLING_USAGE_FOLLOW),
  });
}

/** The workspaces' sandbox setup and size the windows hold, read and written over the service's calls (`workspace-sandbox.ts`). */
function workspaceSandboxPart({ dependencies, served, gate }: WorkspacesReach) {
  const { kernel, client } = dependencies;

  return workspaceSandbox({
    pool: dependencies.pool,
    focus: dependencies.focus,
    gate,
    accountId: dependencies.accountId,
    now: kernel.now,
    calls: {
      setup: (workspaceId) => served(client.workspaces.sandboxSetup(workspaceId)),
      size: (workspaceId) => served(client.workspaces.sandboxSize(workspaceId)),
      putInstallScript: ({ workspaceId, script }) =>
        served(client.workspaces.putInstallScript(workspaceId, script)),
      putRepositorySetup: ({ workspaceId, repository, script }) =>
        served(client.workspaces.putRepositorySetup(workspaceId, repository, script)),
      putRunActions: ({ workspaceId, repository, actions }) =>
        served(client.workspaces.putRunActions(workspaceId, repository, actions)),
      putSize: ({ workspaceId, vcpus }) =>
        served(client.workspaces.putSandboxSize(workspaceId, vcpus)),
      moved: (workspaceId, userId, poll, after) =>
        served(
          client.workspaces.liveRead(
            WORKSPACE_SANDBOX_MOVED_READ,
            { userId, workspaceId },
            poll ? { after } : undefined,
          ),
        ),
    },
    kept: {
      setup: keptWorkspaceRead(
        dependencies,
        "sandboxSetup",
        workspaceSandboxSetupAnswerSchema,
        (setup: WorkspaceSandboxSetupAnswer) => setup,
        (kept): WorkspaceSandboxSetupAnswer => kept,
      ),
      size: keptWorkspaceRead(
        dependencies,
        "sandboxSize",
        workspaceSandboxSizeAnswerSchema,
        (size: WorkspaceSandboxSizeAnswer) => size,
        (kept): WorkspaceSandboxSizeAnswer => kept,
      ),
    },
    tell: {
      setup: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_SANDBOX_SETUP_FOLLOW),
      size: liveTold(kernel.emit, WORKSPACE_FOLLOWS.WORKSPACE_SANDBOX_SIZE_FOLLOW),
    },
  });
}

/** A write drawn at once's answer as the act answers it: the service's answer, or its refusal. */
function sandboxAnswered<Answer>(
  written: WorkspaceCallResult<Answer>,
): Effect.Effect<Answer, ActRefused> {
  return written.ok
    ? Effect.succeed(written.answer)
    : workspaceRefused(written.failure, written.cause);
}

/**
 * The sandbox setup's and size's reads and writes: each write drawn at once
 * where the workspace has Instant surfaces on (`instantIn`), and sent and
 * answered as it always was where not.
 */
function workspaceSandboxActs(
  reach: WorkspacesReach,
  { sandbox }: WorkspaceParts,
): Pick<
  HostActTable<typeof WORKSPACE_ACTS>,
  | "WORKSPACE_SANDBOX_SETUP_READ"
  | "WORKSPACE_INSTALL_SCRIPT_PUT"
  | "WORKSPACE_REPOSITORY_SETUP_PUT"
  | "WORKSPACE_RUN_ACTIONS_PUT"
  | "WORKSPACE_SANDBOX_SIZE_READ"
  | "WORKSPACE_SANDBOX_SIZE_PUT"
> {
  const { dependencies } = reach;
  const { client } = dependencies;

  /** `atOnce` where the workspace `input` names draws its writes at once, `waited` where not. */
  const instantOr =
    <Input extends { readonly workspaceId: string }, Answer>(
      atOnce: (input: Input) => Effect.Effect<WorkspaceCallResult<Answer>>,
      waited: (input: Input) => Effect.Effect<Answer, ActRefused>,
    ) =>
    (input: Input): Effect.Effect<Answer, ActRefused> =>
      Effect.suspend(() =>
        instantIn(dependencies, input.workspaceId)
          ? Effect.flatMap(atOnce(input), sandboxAnswered)
          : waited(input),
      );

  return {
    WORKSPACE_SANDBOX_SETUP_READ: ({ workspaceId }) =>
      workspaceAsked(reach, client.workspaces.sandboxSetup(workspaceId)),
    WORKSPACE_INSTALL_SCRIPT_PUT: instantOr(sandbox.installScript, ({ workspaceId, script }) =>
      workspaceAsked(reach, client.workspaces.putInstallScript(workspaceId, script)),
    ),
    WORKSPACE_REPOSITORY_SETUP_PUT: instantOr(
      sandbox.repositorySetup,
      ({ workspaceId, repository, script }) =>
        workspaceAsked(
          reach,
          client.workspaces.putRepositorySetup(workspaceId, repository, script),
        ),
    ),
    WORKSPACE_RUN_ACTIONS_PUT: instantOr(
      sandbox.runActions,
      ({ workspaceId, repository, actions }) =>
        workspaceAsked(reach, client.workspaces.putRunActions(workspaceId, repository, actions)),
    ),
    WORKSPACE_SANDBOX_SIZE_READ: ({ workspaceId }) =>
      workspaceAsked(reach, client.workspaces.sandboxSize(workspaceId)),
    WORKSPACE_SANDBOX_SIZE_PUT: instantOr(sandbox.chosenSize, ({ workspaceId, vcpus }) =>
      workspaceAsked(reach, client.workspaces.putSandboxSize(workspaceId, vcpus)),
    ),
  };
}

function workspaceBillingActs(
  reach: WorkspacesReach,
): Pick<
  HostActTable<typeof WORKSPACE_ACTS>,
  | "WORKSPACE_BILLING_STATUS"
  | "WORKSPACE_BILLING_MEMBERS"
  | "WORKSPACE_BILLING_DAILY"
  | "WORKSPACE_BILLING_BREAKDOWN"
  | "WORKSPACE_BILLING_TOKENS"
  | "WORKSPACE_BILLING_ACTIVITY"
  | "WORKSPACE_BILLING_SETUP"
  | "WORKSPACE_BILLING_PORTAL"
> {
  const { client } = reach.dependencies;

  return {
    WORKSPACE_BILLING_STATUS: ({ workspaceId }) =>
      workspaceAsked(reach, client.workspaces.billingStatus(workspaceId)),
    WORKSPACE_BILLING_MEMBERS: ({ workspaceId }) =>
      workspaceAsked(reach, client.workspaces.billingMembers(workspaceId)),
    WORKSPACE_BILLING_DAILY: ({ workspaceId, month }) =>
      workspaceAsked(reach, client.workspaces.billingDaily(workspaceId, month)),
    WORKSPACE_BILLING_BREAKDOWN: ({ workspaceId, month }) =>
      workspaceAsked(reach, client.workspaces.billingBreakdown(workspaceId, month)),
    WORKSPACE_BILLING_TOKENS: ({ workspaceId, month }) =>
      workspaceAsked(reach, client.workspaces.billingTokens(workspaceId, month)),
    WORKSPACE_BILLING_ACTIVITY: ({ workspaceId, month }) =>
      workspaceAsked(reach, client.workspaces.billingActivity(workspaceId, month)),
    WORKSPACE_BILLING_SETUP: ({ workspaceId }) =>
      workspaceAsked(reach, client.workspaces.billingSetup(workspaceId)),
    WORKSPACE_BILLING_PORTAL: ({ workspaceId }) =>
      workspaceAsked(reach, client.workspaces.billingPortal(workspaceId)),
  };
}

function workspaceFollowActs({
  people,
  tokens,
  integrated,
  sandbox,
  environment,
  personMachines,
  billing,
  billingUsage,
}: WorkspaceParts): HostActTable<typeof WORKSPACE_FOLLOWS> {
  const { membersReads, invitationsReads } = people;
  const { integrations, slackChannels } = integrated;
  const { tokenRepositories } = tokens;

  return {
    WORKSPACE_MEMBERS_FOLLOW: {
      hold: ({ workspaceId }) => membersReads.held.hold(workspaceId),
      retry: ({ workspaceId }) => membersReads.held.retry(workspaceId),
    },
    WORKSPACE_INVITATIONS_FOLLOW: {
      hold: ({ workspaceId }) => invitationsReads.held.hold(workspaceId),
      retry: ({ workspaceId }) => invitationsReads.held.retry(workspaceId),
    },
    WORKSPACE_INTEGRATIONS_FOLLOW: {
      hold: ({ workspaceId }) => integrations.hold(workspaceId),
      retry: ({ workspaceId }) => integrations.retry(workspaceId),
    },
    WORKSPACE_ENVIRONMENT_FOLLOW: {
      hold: ({ workspaceId }) => environment.held.hold(workspaceId),
      retry: ({ workspaceId }) => environment.held.retry(workspaceId),
    },
    WORKSPACE_SLACK_CHANNELS_FOLLOW: {
      hold: ({ workspaceId }) => slackChannels.hold(workspaceId),
      retry: ({ workspaceId }) => slackChannels.retry(workspaceId),
    },
    WORKSPACE_SANDBOX_SETUP_FOLLOW: {
      hold: ({ workspaceId }) => sandbox.setup.hold(workspaceId),
      retry: ({ workspaceId }) => sandbox.setup.retry(workspaceId),
    },
    WORKSPACE_SANDBOX_SIZE_FOLLOW: {
      hold: ({ workspaceId }) => sandbox.size.hold(workspaceId),
      retry: ({ workspaceId }) => sandbox.size.retry(workspaceId),
    },
    WORKSPACE_TOKEN_REPOSITORIES_FOLLOW: {
      hold: ({ workspaceId }) => tokenRepositories.hold(workspaceId),
      retry: ({ workspaceId }) => tokenRepositories.retry(workspaceId),
    },
    WORKSPACE_PERSON_MACHINES_FOLLOW: {
      hold: (key) => personMachines.hold(new PersonMachinesKey(key)),
      retry: (key) => personMachines.retry(new PersonMachinesKey(key)),
    },
    WORKSPACE_BILLING_FOLLOW: {
      hold: ({ workspaceId }) => billing.hold(workspaceId),
      retry: ({ workspaceId }) => billing.retry(workspaceId),
    },
    WORKSPACE_BILLING_USAGE_FOLLOW: {
      hold: ({ workspaceId }) => billingUsage.hold(workspaceId),
      retry: ({ workspaceId }) => billingUsage.retry(workspaceId),
    },
  };
}

export const composeWorkspaces = /* @__PURE__ */ Effect.fn("host/composeWorkspaces")(function* (
  dependencies: WorkspacesDependencies,
): Effect.fn.Return<WorkspacesComposer, never, Scope.Scope | HttpClient.HttpClient> {
  const { kernel, account } = dependencies;
  const http = yield* HttpClient.HttpClient;

  const reach: WorkspacesReach = {
    dependencies,
    served: (call) => Effect.provideService(call, HttpClient.HttpClient, http),
    gate: () => kernel.runMode.sendsNetwork && account.capabilitiesActive(),
  };

  const { gate } = reach;
  const list = yield* workspaceList(reach);
  const people = yield* workspacePeople(reach);
  const tokens = yield* workspaceTokenRepositories(reach);
  const integrated = yield* workspaceIntegrations(reach);
  const sandbox = yield* workspaceSandboxPart(reach);
  const environment = yield* workspaceEnvironment(reach);
  const github = yield* githubStanding(reach);
  const personMachines = yield* workspacePersonMachines(reach);
  const billing = yield* workspaceBilling(reach);
  const billingUsage = yield* workspaceBillingUsage(reach);

  const parts: WorkspaceParts = {
    list,
    people,
    tokens,
    integrated,
    sandbox,
    environment,
    personMachines,
    billing,
    billingUsage,
  };

  const methods: HostMethodTable = {
    [GATEWAY_METHOD.WORKSPACES_REFRESH]: () =>
      Effect.gen(function* () {
        yield* dependencies.focus.raise;

        if (!gate()) return {};
        yield* list.photosListed;
        yield* github.readGithubWhenStale;

        return {};
      }),
  };

  return {
    acts: {
      ...workspaceRowActs(reach, parts),
      ...workspacePeopleActs(reach, parts),
      ...workspaceConnectionActs(reach, parts),
      ...workspaceSettingActs(reach, parts),
      ...workspaceEnvironmentActs(reach, parts),
      ...workspaceSandboxActs(reach, parts),
      ...workspaceBillingActs(reach),
      ...workspaceMachinesActs(reach),
      ...github.acts,
      ...adminActs(reach),
      ...workspaceFollowActs(parts),
    },
    methods,
    laid: Effect.gen(function* () {
      yield* people.membersReads.held.open;
      yield* people.invitationsReads.held.open;

      if (gate()) yield* list.standOnLocal;
    }),
    open: Effect.gen(function* () {
      yield* tokens.tokenRepositories.open;
      yield* integrated.integrations.open;
      yield* integrated.slackChannels.open;
      yield* sandbox.open;
      yield* environment.held.open;
      yield* personMachines.open;
      yield* billing.open;
      yield* billingUsage.open;

      if (!gate()) return;
      yield* list.followed;
      yield* github.opened;
    }),
    refreshed: Effect.all([list.followed, list.photosListed, github.readGithubWhenStale], {
      discard: true,
    }),
    reset: Effect.gen(function* () {
      yield* tokens.tokenRepositoryWritten.letGo;
      yield* people.membersReads.held.end;
      yield* people.invitationsReads.held.end;
      yield* list.photosReset;
      yield* tokens.tokenRepositories.end;
      yield* integrated.integrations.end;
      yield* integrated.slackChannels.end;
      yield* sandbox.end;
      yield* environment.held.end;
      yield* personMachines.end;
      yield* billing.end;
      yield* billingUsage.end;
      yield* list.reset;
      yield* github.reset;
      yield* github.forgotten;
    }),
    lifetime: Effect.void,
  };
});
