import assert from "node:assert/strict";
import {
  CALL_FAULT,
  type FollowersWritten,
  GITHUB_CONNECTION_CALL_FAILURE,
  type GitHubRepositoriesAnswer,
  type GitHubRepositoryIssueAnswer,
  type GitHubRepositoryPullRequestAnswer,
  type TaskCallResult,
  type TaskStarted,
  type TaskWritten,
  WORKSPACE_CALL_FAILURE,
  type WorkspaceCallResult,
} from "@repo/features";
import type { BillingDailyUsageAnswer, BillingStatusAnswer } from "@repo/features/billing-wire";
import { AGENT_BROWSER_TABS_READ, TASK_BROWSER_TABS_READ } from "@repo/features/browser-tabs-live";
import {
  MEDIA_COMMENTS_READ,
  PAGE_COMMENTS_READ,
  TASK_COMMENTS_READ,
} from "@repo/features/description-comment-live";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { applyDocumentEdit, type DescriptionEditAnswer } from "@repo/features/description-edit";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import type { GitHubConnection } from "@repo/features/github-connection-wire";
import { WRITE_UNTAKEN, type WriteUntaken } from "@repo/features/keyed-write";
import { LINK_PREVIEW_UNANSWERED } from "@repo/features/link-preview-view";
import {
  LIVE_POLL_URL,
  LIVE_READ,
  LIVE_SIGNED_OUT,
  type LiveRead,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import type { PageVersion } from "@repo/features/page-wire";
import { PICTURE_TYPE, type PictureType } from "@repo/features/picture-wire";
import type { WorkspaceSentry } from "@repo/features/sentry-install-wire";
import { SIDEBAR_READ } from "@repo/features/sidebar-live";
import type { WorkspaceSlackBot } from "@repo/features/slack-bot-wire";
import { TASK_HISTORY_READ } from "@repo/features/task-history-live";
import {
  PERSON_PAGE_AGENTS,
  PERSON_PAGE_READ,
  PERSON_PAGE_TASKS,
  SETTLED_PAGE_SIZE,
  TASK_LIST_READ,
  TASK_PAGE_READ,
  TASK_RELATIONS_READ,
  TASK_ROWS_READ,
  TASK_SEARCH_READ,
} from "@repo/features/task-list-live";
import { AGENT_PAGES_READ, TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { TASK_RECORD_READ } from "@repo/features/task-record-live";
import type {
  TaskSections,
  TaskSectionsWritten,
  TaskSectionWrite,
} from "@repo/features/task-section-wire";
import {
  DESCRIPTION_ACTOR,
  type DescriptionRevisionAnswer,
  type DescriptionRevisionsAnswer,
  type RepositoryPin,
  type RepositoryPinsWritten,
  TASK_PRIORITY,
  TASK_STATUS,
  type Task,
  type TaskAgentsSummary,
  type TaskCreateRequest,
  type TaskFileAnswer,
  type TaskFileRequest,
  type TaskSkillsAnswer,
  type TaskTreeAnswer,
} from "@repo/features/task-wire";
import {
  type BlockCallFailure,
  BROWSER_TAB_OPEN_FAILURE,
  type FollowerCallFailure,
  type HeldTask,
  type ListedTasksView,
  listedTasksViewSchema,
  type ParentCallFailure,
  PICTURE_KEEP_FAILURE,
  type RelationCallFailure,
  type RepositoryCallFailure,
  TASK_CALL_FAILURE,
  type TaskCallFailure,
  type TasksCommentAnswer,
  type TasksCommentMarkAnswer,
} from "@repo/features/tasks-view";
import { WORKSPACE_ENVIRONMENT_READ } from "@repo/features/workspace-environment-live";
import type { WorkspaceEnvironmentAnswer } from "@repo/features/workspace-environment-wire";
import { WORKSPACE_INTEGRATIONS_READ } from "@repo/features/workspace-integrations-live";
import type { WorkspaceInvitation } from "@repo/features/workspace-invitation-wire";
import {
  WORKSPACE_INVITATIONS_READ,
  WORKSPACE_MEMBERS_READ,
  WORKSPACES_READ,
} from "@repo/features/workspace-live";
import { WORKSPACE_SANDBOX_MOVED_READ } from "@repo/features/workspace-sandbox-moved-live";
import type { WorkspaceSandboxSetupAnswer } from "@repo/features/workspace-sandbox-setup-wire";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMachinesAnswer,
  type WorkspaceMember,
  type WorkspacePhotoType,
} from "@repo/features/workspace-wire";
import {
  GATEWAY_CLIENT_ROLE,
  GATEWAY_EVENT,
  type GatewayEventKind,
  type GatewayMethod,
} from "@repo/gateway";
import { type EntityPool, entityPool } from "@repo/sync";
import type { TaskFollowerWire, WireBoundaryInput, WireRecord, WireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { noNetwork } from "@repo/wire/testing";
import { Data, Deferred, Duration, Effect, FiberMap, Predicate, Result, type Scope } from "effect";
import { TestClock } from "effect/testing";
import { type AppHeldTasks, type AppHostRead, NO_KEYS_HELD } from "../app-state.js";
import { composeTasks, type TasksClient } from "../compose-tasks.js";
import { composeWorkspaces, type WorkspacesClient } from "../compose-workspaces.js";
import {
  type ActInput,
  type ActOutput,
  type FollowKey,
  type TASKS_ACTS,
  type TASKS_FOLLOWS,
  WORKSPACE_ACTS,
} from "../contract/index.js";
import type { DraftStore } from "../description-drafts.js";
import type { HeldKeptStore } from "../held-kept.js";
import { type ActHandler, ActRefused, type HostActTable } from "../host-acts.js";
import { KEPT_CONTENT_CHARACTERS, keptContent } from "../kept-content.js";
import type { AgentRow } from "../task-list-rows.js";
import { windowFocus } from "../window-focus.js";
import { type PolledLive, polledLive } from "./polled-live.js";
import { recordingEmit } from "./recording-emit.js";

type TasksActName = keyof typeof TASKS_ACTS;

type EditFailure =
  | typeof TASK_CALL_FAILURE.UNANSWERED
  | typeof TASK_CALL_FAILURE.NOT_FOUND
  | typeof WRITE_UNTAKEN.ALREADY_WRITTEN;

export const INVITES = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

export const INVITES_TEXT = "# Teammate invitations";
export const BILLING = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

export function task(id: string, name: string, body: string, updatedAt: number): Task {
  return {
    id,
    workspaceId: "workspace-personal",
    name,
    createdAt: 1_000,
    updatedAt,
    repository: null,
    description: {
      body,
      assumptions: [{ text: "An invite expires after 7 days." }],
    },
  };
}

const MARKED_AT = 5_000;

const FAKE_MANAGER = {
  name: "Rollout",
  face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL },
} as const;

export interface FakeService extends TasksClient, WorkspacesClient {
  listLive: (userId: string | undefined, sync: string | undefined) => Effect.Effect<unknown>;
  tasks: Task[];
  threads: Record<string, DescriptionCommentThread[]>;
  commentCalls: string[];
  commentAnswer: TasksCommentAnswer | undefined;
  commentMarkAnswer: TasksCommentMarkAnswer | undefined;
  commentGate: Deferred.Deferred<void> | undefined;
  commentLives: Record<string, PolledLive<CommentPart, typeof NOT_FOUND_LIVE>>;
  mediaCommentLives: Record<string, PolledLive<CommentPart, typeof NOT_FOUND_LIVE>>;
  pageCommentLives: Record<string, PolledLive<CommentPart, typeof NOT_FOUND_LIVE>>;
  agents: Record<string, TaskAgentsSummary>;
  liveListReads: number;
  liveSince: number | undefined;
  deleteFails: boolean;
  taskRowsFail: boolean;
  syncAsks: FollowedAsk[];
  cursorRefused: boolean;
  strayGone: FollowedStray | undefined;
  setsDelayed: FollowedDelay | undefined;
  setsMoved: () => void;
  settledPageFails: boolean;
  taskRowsAnswered: Map<string, Effect.Effect<void>>;
  taskRowAgents: AgentRow[];
  personHiddenAgents: number;
  deleteAnswered: Effect.Effect<void>;
  relationFails: boolean;
  relationAnswered: Effect.Effect<void>;
  createAnswer: TaskCallResult<TaskStarted, RepositoryCallFailure>;
  createKeys: (string | undefined)[];
  createRequests: TaskCreateRequest[];
  repositoriesAnswer: TaskCallResult<GitHubRepositoriesAnswer, typeof TASK_CALL_FAILURE.UNANSWERED>;
  repositoryUnreachable: boolean;
  readonly reads: string[];
  recordLives: Record<string, PolledLive<RecordPart, typeof NOT_FOUND_LIVE>>;
  opensUnanswered: number;
  pageLives: Record<string, PolledLive<"pages", typeof NOT_FOUND_LIVE>>;
  browserTabLives: Record<string, PolledLive<"tabs", typeof NOT_FOUND_LIVE>>;
  historyLives: Record<string, PolledLive<"revisions", HistoryRefusal>>;
  files: Record<string, TaskFileAnswer>;
  folders: Record<string, TaskTreeAnswer>;
  skills: Record<string, TaskSkillsAnswer>;
  places: Record<
    string,
    Record<
      string,
      {
        files: Record<string, TaskFileAnswer>;
        folders: Record<string, TaskTreeAnswer>;
        skills: TaskSkillsAnswer;
      }
    >
  >;
  pullRequests: Record<string, Record<string, Map<number, GitHubRepositoryPullRequestAnswer>>>;
  pullRequestQuota: number | undefined;
  tokenRepositorySet: { readonly ok: true; readonly answer: readonly [] } | undefined;
  sandboxSetup: WorkspaceSandboxSetupAnswer | undefined;
  machines: WorkspaceMachinesAnswer | undefined;
  billing: BillingStatusAnswer | undefined;
  billingUsage: BillingDailyUsageAnswer | undefined;
  installScriptAnswered: Effect.Effect<void>;
  pullRequestGate: Deferred.Deferred<void> | undefined;
  issues: Record<string, Record<string, Map<number, GitHubRepositoryIssueAnswer>>>;
  history: DescriptionRevisionsAnswer | undefined;
  olderHistory: Record<number, DescriptionRevisionsAnswer>;
  revisions: Record<number, DescriptionRevisionAnswer["revision"]>;
  pages: PageVersion[];
  pictures: Map<string, Map<string, { contentType: PictureType; base64: string }>>;
  editAnswer: DescriptionEditAnswer | undefined;
  editTxid: string | undefined;
  editUntaken: Exclude<EditFailure, typeof TASK_CALL_FAILURE.NOT_FOUND> | undefined;
  editKeys: (string | undefined)[];
  editCause: FailureFacts;
  editAnswered: Effect.Effect<void>;
  pins: RepositoryPin[];
  pinsFail: boolean;
  pinTxid: string | undefined;
  markTxid: string | undefined;
  markFails: boolean;
  markUntaken: WriteUntaken | undefined;
  markKeys: (string | undefined)[];
  repositoryTxid: string | undefined;
  markAnswered: Effect.Effect<void>;
  pinAnswered: Effect.Effect<void>;
  sections: TaskSections | undefined;
  sectionWrites: TaskSectionWrite[];
  sectionRefused: TaskSectionWrite["kind"] | undefined;
  renameUntaken: WriteUntaken | undefined;
  writeGate: Deferred.Deferred<void> | undefined;
  renameKeys: (string | undefined)[];
  sectionAnswered: Effect.Effect<void>;
  memberships: Workspace[];
  installUrl: string;
  workspacesFail: boolean;
  workspacesSignedOut: boolean;
  renamedAgain: string | undefined;
  renameAnswered: Effect.Effect<void>;
  experimentAnswered: Effect.Effect<void>;
  roleAnswered: Effect.Effect<void>;
  slugTaken: string | undefined;
  slugAnswered: Effect.Effect<void>;
  followMisses: boolean;
  readonly live: {
    readonly workspaces: PolledLive<"workspaces" | "installations" | "experiments">;
    readonly sidebar: PolledLive<"sections" | "entries" | "agentEntries" | "pins">;
    readonly people: PolledLive<
      "members" | "former",
      { readonly failure: typeof WORKSPACE_CALL_FAILURE.NOT_FOUND }
    >;
    readonly invitations: PolledLive<"invitations">;
    readonly integrations: PolledLive<
      | "linearOrganizations"
      | "sentryInstallations"
      | "slackInstallation"
      | "slackChannelRepositories"
    >;
    readonly environment: PolledLive<"variables">;
    readonly list: PolledLive<
      "tasks" | "agents" | "issues",
      {
        readonly failure: typeof TASK_CALL_FAILURE.UNANSWERED | typeof LIVE_SIGNED_OUT.failure;
        readonly cause?: FailureFacts;
      }
    >;
  };
  members: Record<string, WorkspaceMember[]>;
  invitations: Record<string, WorkspaceInvitation[]>;
  photos: Record<string, { contentType: WorkspacePhotoType; base64: string }>;
  photosUnanswered: number;
  notPermitted: boolean;
  sentryAnswer: WorkspaceCallResult<WorkspaceSentry>;
  slackBotAnswer: WorkspaceCallResult<WorkspaceSlackBot>;
  integrationsGate: Effect.Effect<void>;
  environmentConfigs: readonly { readonly name: string; readonly value: string }[];
  environmentGate: Effect.Effect<void>;
  variablesSaved: WorkspaceCallResult<WorkspaceEnvironmentAnswer>;
  variablesAnswered: Effect.Effect<void>;
  variableDeleted: WorkspaceCallResult<WorkspaceEnvironmentAnswer>;
  connection: GitHubConnection | undefined;
  githubGate: Effect.Effect<void>;
  connectPages: string[];
}

export const PERSONAL: Workspace = {
  id: "workspace-personal",
  name: "Ada Lovelace",
  slug: "ada-lovelace",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
  githubInstallations: [],
  memberCount: 1,
};

export const ACME: Workspace = {
  id: "workspace-acme",
  name: "acme",
  slug: "acme",
  role: WORKSPACE_ROLE.ADMIN,
  github: { login: "acme", active: true },
  githubInstallations: [{ installationId: 7, login: "acme", active: true }],
  memberCount: 3,
};

const RELAY: Workspace = {
  id: "workspace-relay",
  name: "Relay Labs",
  slug: "relay-labs",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
  githubInstallations: [],
  memberCount: 1,
};

export type RecordPart = "description" | "pages" | "calls" | "code";

type CommentPart = "threads" | "entries" | "files";

export const NOT_FOUND_LIVE = { failure: TASK_CALL_FAILURE.NOT_FOUND } as const;

export type HistoryRefusal =
  | typeof NOT_FOUND_LIVE
  | { readonly failure: typeof TASK_CALL_FAILURE.UNANSWERED; readonly cause: FailureFacts };

const UNANSWERED_LIVE = { failure: TASK_CALL_FAILURE.UNANSWERED } as const;

const INVITATIONS_ORIGIN = "https://app.test";

function sidebarLiveRows(sections: TaskSections | undefined, pins: readonly RepositoryPin[]) {
  return {
    sections: (sections?.sections ?? []).map((section) => ({
      ...section,
      icon: section.icon ?? null,
      position: section.position ?? null,
    })),
    entries: (sections?.entries ?? []).map((entry) => ({
      ...entry,
      position: entry.position ?? null,
    })),
    agentEntries: (sections?.agentEntries ?? []).map((entry) => ({
      ...entry,
      position: entry.position ?? null,
    })),
    pins,
  };
}

function workspacesLiveRows(workspaces: readonly Workspace[]) {
  return {
    workspaces: workspaces.map((each) => ({
      id: each.id,
      name: each.name,
      slug: each.slug ?? "",
      own: each.id === PERSONAL.id,
      personal: each.personal === true,
      role: each.role,
      memberCount: each.memberCount ?? 1,
      photoVersion: each.photoVersion ?? null,
      ownerImage: null,
    })),
    installations: workspaces.flatMap((each) =>
      (each.githubInstallations ?? []).map((installation, linkedAt) => ({
        workspaceId: each.id,
        ...installation,
        linkedAt,
      })),
    ),
    experiments: workspaces.flatMap((each) =>
      (each.experiments ?? []).map(({ changedBy, ...choice }) => ({
        workspaceId: each.id,
        ...choice,
        changedById: changedBy?.id ?? null,
        changedByName: changedBy?.name ?? null,
      })),
    ),
  };
}

const INSTALL_URL = "https://github.com/apps/luke/installations/new?state=intent-1";

const UNANSWERED_WORKSPACE = { ok: false, failure: WORKSPACE_CALL_FAILURE.UNANSWERED } as const;

const NOT_PERMITTED_WORKSPACE = {
  ok: false,
  failure: WORKSPACE_CALL_FAILURE.NOT_PERMITTED,
} as const;

export const EDITED_AT = 7_000;

type ListAt = Map<string, ReadonlyMap<"tasks" | "agents", ReadonlyMap<string, string>>>;

interface FollowedAsk {
  readonly read: string;
  readonly id: string;
  readonly sync: string;
}

interface FollowedStray {
  readonly read: string;
  readonly id: string;
  readonly gone: readonly string[];
}

interface FollowedDelay {
  readonly read: string;
  readonly id: string;
  readonly until: Effect.Effect<void>;
}

interface SetRows {
  readonly tasks: readonly unknown[];
  readonly agents: readonly unknown[];
  readonly counts?: readonly unknown[];
}

function setAnswer(rows: SetRows, next: string) {
  const part = (carried: readonly unknown[]): SealedLiveQueryWire => ({
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: 0,
    digest: next,
    rows: carried,
  });

  return {
    url: LIVE_POLL_URL,
    queries: {
      tasks: part(rows.tasks),
      agents: part(rows.agents),
      ...(rows.counts === undefined ? undefined : { counts: part(rows.counts) }),
    },
  };
}

function answeredTo(
  answer: TaskFileAnswer | undefined,
  window: TaskFileRequest,
): TaskFileAnswer | undefined {
  if (answer === undefined || window.raw !== true || !("file" in answer)) return answer;
  const { path, repository, branch, lines } = answer.file;

  return { text: { path, repository, branch: window.ref ?? branch, text: lines.join("\n") } };
}

function rowIdOf<Row>(row: Row): string | undefined {
  return Predicate.isObjectOrArray(row) && "id" in row && Predicate.isString(row.id)
    ? row.id
    : undefined;
}

function rowsById(rows: readonly unknown[] | undefined): ReadonlyMap<string, string> {
  return new Map(
    (rows ?? []).flatMap((row) => {
      const id = rowIdOf(row);

      return Predicate.isString(id) ? [[id, JSON.stringify(row)] as const] : [];
    }),
  );
}

function listBySyncId<
  Answer extends {
    readonly queries: { readonly tasks: SealedLiveQueryWire; readonly agents: SealedLiveQueryWire };
  },
>(answer: Answer, past: string | undefined, listAt: ListAt): Answer {
  const next = answer.queries.tasks.digest ?? "0";
  const before = past === undefined ? undefined : listAt.get(past);

  const now = new Map([
    ["tasks", rowsById(answer.queries.tasks.rows)],
    ["agents", rowsById(answer.queries.agents.rows)],
  ] as const);

  listAt.set(next, now);

  const part = (name: "tasks" | "agents"): SealedLiveQueryWire => {
    const query = answer.queries[name];
    const sync = past === undefined ? { next } : { past, next };
    const was = before?.get(name);
    const ids = now.get(name) ?? new Map<string, string>();

    if (was === undefined || query.rows === undefined) return { ...query, sync };

    const rows = query.rows.filter((row) => {
      const id = rowIdOf(row);

      return Predicate.isString(id) && was.get(id) !== ids.get(id);
    });

    const gone = [...was.keys()].filter((id) => !ids.has(id));

    return { ...query, rows, sync, ...(gone.length !== 0 && { gone }) };
  };

  return {
    ...answer,
    queries: { ...answer.queries, tasks: part("tasks"), agents: part("agents") },
  };
}

const READER_ID = "user-dana";

export function fakeService(tasks: Task[]): FakeService {
  let memberships: Workspace[] = [PERSONAL];
  const listAt: ListAt = new Map();
  const setsAt = new Map<string, Map<string, ListAt>>();
  let setsVersion = 0;
  let setsMoved = Deferred.makeUnsafe<void>();
  let followMisses = false;

  const setAt = (read: string, id: string): ListAt => {
    const ofRead = setsAt.get(read) ?? new Map<string, ListAt>();
    setsAt.set(read, ofRead);
    const at = ofRead.get(id) ?? new Map();
    ofRead.set(id, at);

    return at;
  };

  const countsAt = new WeakMap<ListAt, Map<string, string>>();

  const followedSet = (
    read: string,
    id: string,
    sync: string,
    now: () => SetRows,
    answered: Effect.Effect<void> = Effect.void,
    bound: (rows: SetRows) => SetRows = (rows) => rows,
  ) =>
    Effect.gen(function* () {
      service.syncAsks.push({ read, id, sync });
      yield* answered;

      if (sync !== "" && sync === String(setsVersion) && !service.cursorRefused) {
        yield* Deferred.await(setsMoved);
      }

      if (service.taskRowsFail) return UNANSWERED_LIVE;
      const at = setAt(read, id);
      const past = service.cursorRefused || !at.has(sync) ? undefined : sync;
      const next = String(setsVersion);
      const rows = now();
      const moved = listBySyncId(setAnswer(rows, next), past, at);
      const counts = countsAt.get(at) ?? new Map<string, string>();
      countsAt.set(at, counts);
      const counted = JSON.stringify(rows.counts ?? []);
      const countsMoved = past === undefined || counts.get(past) !== counted;
      counts.set(next, counted);

      const answer =
        past === undefined
          ? listBySyncId(setAnswer(bound(rows), next), undefined, new Map())
          : countsMoved || moved.queries.counts === undefined
            ? moved
            : {
                ...moved,
                queries: { ...moved.queries, counts: { ...moved.queries.counts, rows: [] } },
              };

      const stray = service.strayGone;
      const delay = service.setsDelayed;

      if (delay !== undefined && delay.read === read && delay.id === id) {
        service.setsDelayed = undefined;
        yield* delay.until;
      }

      if (past === undefined || stray === undefined || stray.read !== read || stray.id !== id) {
        return answer;
      }

      const { agents } = answer.queries;

      return {
        ...answer,
        queries: {
          ...answer.queries,
          agents: { ...agents, gone: [...(agents.gone ?? []), ...stray.gone] },
        },
      };
    });

  const followersWrite = (
    taskId: string,
    change: (followers: readonly TaskFollowerWire[]) => readonly TaskFollowerWire[],
  ) =>
    Effect.sync((): TaskCallResult<FollowersWritten, FollowerCallFailure> => {
      const found = service.tasks.find((candidate) => candidate.id === taskId);

      if (found === undefined) return { ok: false, failure: TASK_CALL_FAILURE.NOT_FOUND };
      const followers = change(found.followers ?? []);
      service.tasks = service.tasks.map((candidate) =>
        candidate.id === taskId ? { ...candidate, followers } : candidate,
      );

      return { ok: true, answer: { followers } };
    });

  const writeGated = <Answer>(answer: () => Answer) =>
    Effect.andThen(
      service.writeGate === undefined ? Effect.void : Deferred.await(service.writeGate),
      Effect.sync(answer),
    );

  const live: FakeService["live"] = {
    workspaces: polledLive<"workspaces" | "installations" | "experiments">(
      ["workspaces", "installations", "experiments"],
      () => workspacesLiveRows(memberships),
    ),
    sidebar: polledLive<"sections" | "entries" | "agentEntries" | "pins">(
      ["sections", "entries", "agentEntries", "pins"],
      () => sidebarLiveRows(service.sections, service.pins),
    ),
    people: polledLive<
      "members" | "former",
      { readonly failure: typeof WORKSPACE_CALL_FAILURE.NOT_FOUND }
    >(["members", "former"]),
    invitations: polledLive<"invitations">(["invitations"]),
    integrations: polledLive<
      | "linearOrganizations"
      | "sentryInstallations"
      | "slackInstallation"
      | "slackChannelRepositories"
    >([
      "linearOrganizations",
      "sentryInstallations",
      "slackInstallation",
      "slackChannelRepositories",
    ]),
    environment: polledLive<"variables">(["variables"]),
    list: polledLive<
      "tasks" | "agents" | "issues",
      {
        readonly failure: typeof TASK_CALL_FAILURE.UNANSWERED | typeof LIVE_SIGNED_OUT.failure;
        readonly cause?: FailureFacts;
      }
    >(["tasks", "agents", "issues"]),
  };

  const asked = <Part extends string, Refused extends { readonly failure: string }>(
    read: PolledLive<Part, Refused>,
    poll: boolean | undefined,
    after: string | undefined,
  ) => (poll === true ? read.poll(after) : Effect.succeed(read.first()));

  const liveOf = (
    name: string,
    params: { readonly id: string; readonly page?: string },
    poll: boolean,
    after: string | undefined,
  ) => {
    const ask = <Part extends string, Refused extends { readonly failure: string }>(
      read: PolledLive<Part, Refused> | undefined,
    ) => (read === undefined ? undefined : asked(read, poll, after));

    if (name === TASK_COMMENTS_READ.name)
      return ask(service.commentLives[params.page ?? params.id]);

    if (name === MEDIA_COMMENTS_READ.name) return ask(service.mediaCommentLives[params.id]);

    if (name === PAGE_COMMENTS_READ.name) return ask(service.pageCommentLives[params.id]);

    if (name === TASK_HISTORY_READ.name) return ask(service.historyLives[params.id]);

    if (name === TASK_RECORD_READ.name) return ask(service.recordLives[params.id]);

    if (name === TASK_PAGES_READ.name || name === AGENT_PAGES_READ.name)
      return ask(service.pageLives[params.id]);

    if (name === TASK_BROWSER_TABS_READ.name || name === AGENT_BROWSER_TABS_READ.name)
      return ask(service.browserTabLives[params.id]);

    return undefined;
  };

  const service: FakeService = {
    tasks,
    threads: {},
    commentCalls: [],
    commentAnswer: undefined,
    commentMarkAnswer: undefined,
    commentGate: undefined,
    commentLives: {},
    mediaCommentLives: {},
    pageCommentLives: {},
    startComment: (taskId, start) =>
      Effect.sync(() => {
        if ("page" in start) throw new Error("the fake holds no page's threads");

        if ("media" in start) throw new Error("the fake holds no media's threads");
        service.commentCalls.push(`start:${taskId}:${start.quote}`);

        const thread: DescriptionCommentThread = {
          id: start.id ?? "0f9b5f6e-6a8e-4c51-9a0e-2c1f2f0b7a11",
          scope: start.scope,
          quote: start.quote,
          anchor: start.anchor,
          section: "Goal",
          status: DESCRIPTION_COMMENT_STATUS.OPEN,
          entries: [
            {
              id: "5f2b0c1e-8d3a-4c7b-9e6f-1a2b3c4d5e6f",
              kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
              writer: {
                actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
                by: { userId: "u1", name: "Dean" },
              },
              words: start.words,
              at: 1,
            },
          ],
          createdAt: 1,
          updatedAt: 1,
          revision: 1,
        };

        service.threads[taskId] = [...(service.threads[taskId] ?? []), thread];

        return { thread };
      }),
    actOnComment: (taskId, threadId, action) =>
      Effect.andThen(
        Effect.suspend(() =>
          service.commentGate === undefined ? Effect.void : Deferred.await(service.commentGate),
        ),
        Effect.sync(() => {
          service.commentCalls.push(`act:${taskId}:${threadId}:${action.action}`);

          return service.commentAnswer ?? { deleted: threadId };
        }),
      ),
    agents: {},
    liveListReads: 0,
    liveSince: undefined,
    deleteFails: false,
    taskRowsFail: false,
    syncAsks: [],
    cursorRefused: false,
    strayGone: undefined,
    setsDelayed: undefined,
    setsMoved: () => {
      setsVersion += 1;
      Deferred.doneUnsafe(setsMoved, Effect.void);
      setsMoved = Deferred.makeUnsafe<void>();
    },
    settledPageFails: false,
    taskRowsAnswered: new Map(),
    taskRowAgents: [],
    personHiddenAgents: 0,
    deleteAnswered: Effect.void,
    relationFails: false,
    relationAnswered: Effect.void,
    createAnswer: { ok: false, failure: TASK_CALL_FAILURE.UNANSWERED },
    createKeys: [],
    createRequests: [],
    repositoriesAnswer: { ok: false, failure: TASK_CALL_FAILURE.UNANSWERED },
    repositoryUnreachable: false,
    reads: [],
    recordLives: {},
    opensUnanswered: 0,
    pageLives: {},
    browserTabLives: {},
    historyLives: {},
    files: {},
    folders: {},
    skills: {},
    places: {},
    pullRequests: {},
    pullRequestQuota: undefined,
    tokenRepositorySet: undefined,
    sandboxSetup: undefined,
    machines: undefined,
    billing: undefined,
    billingUsage: undefined,
    installScriptAnswered: Effect.void,
    pullRequestGate: undefined,
    issues: {},
    history: undefined,
    olderHistory: {},
    revisions: {},
    find: () => Effect.succeed({ ok: false, failure: TASK_CALL_FAILURE.NOT_FOUND } as const),
    readRevisions: (_taskId, before) =>
      Effect.sync(() => (before === undefined ? service.history : service.olderHistory[before])),
    readRevision: (_taskId, seq) => Effect.sync(() => service.revisions[seq]),
    pages: [],
    pictures: new Map(),
    keepPicture: (taskId, picture) =>
      Effect.sync(() => {
        const held = service.pictures.get(taskId) ?? new Map();
        service.pictures.set(taskId, held);

        if (held.size >= 2) return { failure: PICTURE_KEEP_FAILURE.TOO_MANY };
        const id = `kept-${held.size + 1}`;
        const [, base64 = ""] = picture.split(",");
        held.set(id, { contentType: PICTURE_TYPE.PNG, base64 });

        return { id };
      }),
    startMediaComment: () => Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
    startPageComment: () => Effect.succeed({ failure: TASK_CALL_FAILURE.UNANSWERED }),
    actOnThread: (threadId, action) =>
      Effect.sync(() => {
        service.commentCalls.push(`act:${threadId}:${action.action}`);

        return service.commentAnswer ?? { failure: TASK_CALL_FAILURE.UNANSWERED };
      }),
    markCommentRead: (threadId, readMark) =>
      Effect.sync(() => {
        service.commentCalls.push(`mark:${threadId}:${readMark}`);

        return service.commentMarkAnswer ?? { failure: TASK_CALL_FAILURE.UNANSWERED };
      }),
    commentVersions: () => Effect.succeed({ versions: [] }),
    mediaCommentCounts: () => Effect.succeed({ counts: {} }),
    readCommentFile: () => Effect.succeed({ failure: TASK_CALL_FAILURE.NOT_FOUND }),
    readPicture: (taskId, attachmentId) =>
      Effect.sync(
        () =>
          service.pictures.get(taskId)?.get(attachmentId) ?? {
            failure: TASK_CALL_FAILURE.NOT_FOUND,
          },
      ),
    readPageVersion: (_taskId, pageId, version) =>
      Effect.sync(() =>
        service.pages.find((page) => page.id === pageId && page.version === version),
      ),
    readNewestPage: (_place, pageId) =>
      Effect.sync(() =>
        service.pages
          .filter((page) => page.id === pageId)
          .reduce<PageVersion | undefined>(
            (newest, page) =>
              newest === undefined || page.version > newest.version ? page : newest,
            undefined,
          ),
      ),
    restore: (taskId, seq, key) =>
      Effect.sync(() => {
        service.editKeys.push(key);

        if (service.editUntaken !== undefined) {
          return { ok: false, failure: service.editUntaken, cause: service.editCause } as const;
        }

        const found = service.tasks.find((candidate) => candidate.id === taskId);
        const revision = service.revisions[seq];

        if (found === undefined || revision === undefined) {
          return { ok: false, failure: TASK_CALL_FAILURE.NOT_FOUND } as const;
        }

        const restored: Task = {
          ...found,
          description: revision.description,
          updatedAt: found.updatedAt + 1,
          lastEdit: {
            actor: DESCRIPTION_ACTOR.DEVELOPER,
            at: found.updatedAt + 1,
            duringCall: false,
          },
        };

        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? restored : candidate,
        );

        return { ok: true, answer: { task: restored, txid: `txid-${seq}` } } as const;
      }),
    editAnswer: undefined,
    editTxid: undefined,
    editUntaken: undefined,
    editKeys: [],
    editCause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
    pins: [],
    pinsFail: false,
    pinTxid: undefined,
    markTxid: undefined,
    markFails: false,
    markUntaken: undefined,
    markKeys: [],
    repositoryTxid: undefined,
    markAnswered: Effect.void,
    pinAnswered: Effect.void,
    sections: undefined,
    sectionWrites: [],
    sectionRefused: undefined,
    renameUntaken: undefined,
    writeGate: undefined,
    renameKeys: [],
    sectionAnswered: Effect.void,
    editAnswered: Effect.void,
    get memberships() {
      return memberships;
    },
    set memberships(next) {
      memberships = next;

      if (!followMisses) live.workspaces.move();
    },
    get followMisses() {
      return followMisses;
    },
    set followMisses(next) {
      followMisses = next;
    },
    live,
    installUrl: INSTALL_URL,
    workspacesFail: false,
    workspacesSignedOut: false,
    renamedAgain: undefined,
    renameAnswered: Effect.void,
    experimentAnswered: Effect.void,
    roleAnswered: Effect.void,
    slugTaken: undefined,
    slugAnswered: Effect.void,
    members: {},
    invitations: {},
    photos: {},
    photosUnanswered: 0,
    notPermitted: false,
    sentryAnswer: UNANSWERED_WORKSPACE,
    slackBotAnswer: UNANSWERED_WORKSPACE,
    integrationsGate: Effect.void,
    environmentConfigs: [],
    environmentGate: Effect.void,
    variablesSaved: UNANSWERED_WORKSPACE,
    variablesAnswered: Effect.void,
    variableDeleted: UNANSWERED_WORKSPACE,
    connection: { connected: false, login: null },
    githubGate: Effect.void,
    connectPages: [],
    github: {
      status: () =>
        Effect.suspend(() => {
          const read = service.connection;

          return Effect.map(service.githubGate, () =>
            read === undefined ? { failure: GITHUB_CONNECTION_CALL_FAILURE.UNANSWERED } : read,
          );
        }),
      connect: () =>
        Effect.sync(() => {
          const url = `https://vespin.dev/connect-github.html?intent=intent-${service.connectPages.length + 1}`;
          service.connectPages.push(url);

          return { url };
        }),
      disconnect: () =>
        Effect.sync(() => {
          service.reads.push("github-disconnect");

          if (service.notPermitted) {
            return { failure: GITHUB_CONNECTION_CALL_FAILURE.NOT_PERMITTED };
          }

          service.connection = { connected: false, login: null };

          return service.connection;
        }),
    },
    admin: {
      read: (params) =>
        Effect.sync(() => {
          service.reads.push(`admin:${params.procedure}`);

          return { answer: { procedure: params.procedure, query: params.query } };
        }),
      favorite: (id, favorite) =>
        Effect.sync(() => {
          service.reads.push(`admin-favorite:${id}:${favorite}`);

          return true;
        }),
    },
    workspaces: {
      tokenRepositories: () => Effect.succeed(UNANSWERED_WORKSPACE),
      setTokenRepository: () => Effect.succeed(service.tokenRepositorySet ?? UNANSWERED_WORKSPACE),
      setTokenRepositories: () => Effect.succeed(UNANSWERED_WORKSPACE),
      setAppRepository: () => Effect.succeed(UNANSWERED_WORKSPACE),
      setAppRepositories: () => Effect.succeed(UNANSWERED_WORKSPACE),
      environment: () => Effect.succeed(UNANSWERED_WORKSPACE),
      putVariable: () => Effect.succeed(UNANSWERED_WORKSPACE),
      saveVariables: () => Effect.as(service.variablesAnswered, service.variablesSaved),
      deleteVariable: () =>
        Effect.andThen(
          service.variablesAnswered,
          Effect.sync(() => service.variableDeleted),
        ),
      sandboxSetup: () =>
        Effect.sync(() =>
          service.sandboxSetup === undefined
            ? UNANSWERED_WORKSPACE
            : ({ ok: true, answer: service.sandboxSetup } as const),
        ),
      machines: () =>
        Effect.sync(() =>
          service.machines === undefined
            ? UNANSWERED_WORKSPACE
            : ({ ok: true, answer: service.machines } as const),
        ),
      putInstallScript: () =>
        Effect.andThen(
          service.installScriptAnswered,
          Effect.sync(() =>
            service.notPermitted ? NOT_PERMITTED_WORKSPACE : UNANSWERED_WORKSPACE,
          ),
        ),
      putRepositorySetup: () => Effect.succeed(UNANSWERED_WORKSPACE),
      putRunActions: () => Effect.succeed(UNANSWERED_WORKSPACE),
      sandboxSize: () => Effect.succeed(UNANSWERED_WORKSPACE),
      putSandboxSize: () => Effect.succeed(UNANSWERED_WORKSPACE),
      billingStatus: () =>
        Effect.sync(() =>
          service.billing === undefined
            ? UNANSWERED_WORKSPACE
            : ({ ok: true, answer: service.billing } as const),
        ),
      billingMembers: () => Effect.succeed(UNANSWERED_WORKSPACE),
      billingDaily: () =>
        Effect.sync(() =>
          service.billingUsage === undefined
            ? UNANSWERED_WORKSPACE
            : ({ ok: true, answer: service.billingUsage } as const),
        ),
      billingBreakdown: () => Effect.succeed(UNANSWERED_WORKSPACE),
      billingTokens: () => Effect.succeed(UNANSWERED_WORKSPACE),
      billingActivity: () => Effect.succeed(UNANSWERED_WORKSPACE),
      billingSetup: () => Effect.succeed(UNANSWERED_WORKSPACE),
      billingPortal: () => Effect.succeed(UNANSWERED_WORKSPACE),
      // SAFETY: each declared read answers its own script's rows, as its declaration's answer.
      liveRead: ((
        read: { readonly name: string },
        params: { readonly workspaceId?: string },
        poll?: { readonly after?: string | undefined },
      ) =>
        Effect.suspend((): Effect.Effect<unknown> => {
          const polled = poll !== undefined;
          const after = poll?.after;
          const workspaceId = params.workspaceId ?? "";

          switch (read.name) {
            case WORKSPACE_INVITATIONS_READ.name:
              if (!polled) service.reads.push(`invitations-live:${workspaceId}`);

              if (service.notPermitted) {
                return Effect.succeed({ failure: WORKSPACE_CALL_FAILURE.NOT_PERMITTED });
              }

              return Effect.map(asked(live.invitations, polled, after), (answer) => ({
                ...answer,
                origin: INVITATIONS_ORIGIN,
              }));
            case WORKSPACE_MEMBERS_READ.name:
              if (!polled) service.reads.push(`people-live:${workspaceId}`);

              if (service.workspacesFail) {
                return Effect.succeed({ failure: WORKSPACE_CALL_FAILURE.UNANSWERED });
              }

              return service.members[workspaceId] === undefined
                ? Effect.succeed({ failure: WORKSPACE_CALL_FAILURE.NOT_FOUND })
                : asked(live.people, polled, after);
            case WORKSPACES_READ.name:
              if (!polled) service.reads.push("workspaces-live");

              if (service.workspacesFail) {
                return Effect.succeed({ failure: WORKSPACE_CALL_FAILURE.UNANSWERED });
              }

              if (service.workspacesSignedOut) return Effect.succeed(LIVE_SIGNED_OUT);

              return Effect.map(asked(live.workspaces, polled, after), (answer) =>
                service.workspacesSignedOut ? LIVE_SIGNED_OUT : answer,
              );
            case WORKSPACE_INTEGRATIONS_READ.name:
              if (!polled) service.reads.push(`integrations-live:${workspaceId}`);

              if (service.notPermitted) {
                return Effect.succeed({ failure: WORKSPACE_CALL_FAILURE.NOT_PERMITTED });
              }

              return Effect.map(asked(live.integrations, polled, after), (answer) => ({
                ...answer,
                linearConfigured: true,
                sentryConfigured: true,
                slackConfigured: true,
              }));
            case WORKSPACE_SANDBOX_MOVED_READ.name:
              return Effect.succeed({ failure: WORKSPACE_CALL_FAILURE.NOT_FOUND });
            case WORKSPACE_ENVIRONMENT_READ.name:
              return Effect.map(
                Effect.andThen(
                  polled ? Effect.void : service.environmentGate,
                  Effect.suspend(() => asked(live.environment, polled, after)),
                ),
                (answer) => ({
                  ...answer,
                  configs: service.environmentConfigs,
                }),
              );
            default:
              return assert.fail(`no script answers the live read ${read.name}`);
          }
        })) as WorkspacesClient["workspaces"]["liveRead"],
      create: (name) =>
        Effect.sync(() => {
          service.reads.push(`create:${name}`);

          if (name !== RELAY.name) {
            return { ...UNANSWERED_WORKSPACE, cause: service.editCause } as const;
          }

          service.memberships = [...service.memberships, RELAY];

          return { ok: true, answer: RELAY } as const;
        }),
      rename: (workspaceId, name) =>
        Effect.sync(() => {
          service.reads.push(`rename:${workspaceId}:${name}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;
          const renamed = service.memberships.find((each) => each.id === workspaceId);

          if (renamed === undefined) return UNANSWERED_WORKSPACE;
          const now = { ...renamed, name };
          const again = service.renamedAgain;
          service.memberships = service.memberships.map((each) =>
            each.id !== workspaceId ? each : again === undefined ? now : { ...now, name: again },
          );

          return { ok: true, answer: now } as const;
        }).pipe(Effect.tap(() => service.renameAnswered)),
      setExperiment: (workspaceId, experiment, on) =>
        Effect.sync(() => {
          service.reads.push(`experimentSet:${workspaceId}:${experiment}:${on}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;
          const found = service.memberships.find((each) => each.id === workspaceId);

          if (found === undefined) return UNANSWERED_WORKSPACE;

          const chosen = {
            experiment,
            on,
            changedBy: { id: "user-dana", name: "Dana" },
            changedAt: 5,
          };

          const now = { ...found, experiments: [chosen] };
          service.memberships = service.memberships.map((each) =>
            each.id === workspaceId ? now : each,
          );

          return { ok: true, answer: now } as const;
        }).pipe(Effect.tap(() => service.experimentAnswered)),
      setPullRequestFooter: () => Effect.succeed(UNANSWERED_WORKSPACE),
      setSlug: (workspaceId, slug) =>
        Effect.sync(() => {
          service.reads.push(`slugSet:${workspaceId}:${slug}`);

          return slug === service.slugTaken
            ? ({ ok: false, failure: WORKSPACE_CALL_FAILURE.SLUG_TAKEN } as const)
            : UNANSWERED_WORKSPACE;
        }).pipe(Effect.tap(() => service.slugAnswered)),
      setPhoto: (workspaceId, photo) =>
        Effect.sync(() => {
          service.reads.push(`photoSet:${workspaceId}:${photo ?? "none"}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;
          const found = service.memberships.find((each) => each.id === workspaceId);

          if (found === undefined) return UNANSWERED_WORKSPACE;
          const { photoVersion: _replaced, ...rest } = found;
          const now = photo === null ? rest : { ...rest, photoVersion: photo };
          service.memberships = service.memberships.map((each) =>
            each.id === workspaceId ? now : each,
          );

          return { ok: true, answer: now } as const;
        }),
      githubConnect: (workspaceId) =>
        Effect.sync(() => {
          service.reads.push(`connect:${workspaceId}`);

          return service.notPermitted
            ? NOT_PERMITTED_WORKSPACE
            : ({ ok: true, answer: service.installUrl } as const);
        }),
      githubDisconnect: (workspaceId) =>
        Effect.sync(() => {
          service.reads.push(`disconnect:${workspaceId}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;
          const disconnected = service.memberships.find((each) => each.id === workspaceId);

          if (disconnected === undefined) return UNANSWERED_WORKSPACE;
          const now = { ...disconnected, github: null, githubInstallations: [] };
          service.memberships = service.memberships.map((each) =>
            each.id === workspaceId ? now : each,
          );

          return { ok: true, answer: now } as const;
        }),
      githubMove: (workspaceId, sourceWorkspaceId) =>
        Effect.sync(() => {
          service.reads.push(`move:${sourceWorkspaceId}->${workspaceId}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;
          const source = service.memberships.find((each) => each.id === sourceWorkspaceId);
          const target = service.memberships.find((each) => each.id === workspaceId);

          if (source === undefined || target === undefined) return UNANSWERED_WORKSPACE;

          const moved = {
            ...target,
            github: source.github,
            githubInstallations: [
              ...(target.githubInstallations ?? []),
              ...(source.githubInstallations ?? []),
            ],
          };

          service.memberships = service.memberships.map((each) =>
            each.id === sourceWorkspaceId
              ? { ...each, github: null, githubInstallations: [] }
              : each.id === workspaceId
                ? moved
                : each,
          );

          return { ok: true, answer: workspaceId } as const;
        }),
      linearInstall: () => Effect.succeed(UNANSWERED_WORKSPACE),
      linearDisconnect: () => Effect.succeed(UNANSWERED_WORKSPACE),
      sentryInstall: () => Effect.succeed(UNANSWERED_WORKSPACE),
      sentryDisconnect: (workspaceId, installationId) =>
        Effect.suspend(() => {
          service.reads.push(`sentry-disconnect:${workspaceId}:${installationId}`);

          return Effect.as(service.integrationsGate, service.sentryAnswer);
        }),
      slackBot: (workspaceId) =>
        Effect.sync(() => {
          service.reads.push(`slack-bot:${workspaceId}`);

          return service.slackBotAnswer;
        }),
      slackBotInstall: () => Effect.succeed(UNANSWERED_WORKSPACE),
      slackBotDisconnect: (workspaceId) =>
        Effect.suspend(() => {
          service.reads.push(`slack-bot-disconnect:${workspaceId}`);

          return Effect.as(service.integrationsGate, service.slackBotAnswer);
        }),
      photo: (workspaceId) =>
        Effect.sync(() => {
          service.reads.push(`photo:${workspaceId}`);
          const photo = service.photos[workspaceId];

          if (service.photosUnanswered > 0) {
            service.photosUnanswered -= 1;

            return UNANSWERED_WORKSPACE;
          }

          return photo === undefined
            ? ({ ok: false, failure: WORKSPACE_CALL_FAILURE.NOT_FOUND } as const)
            : ({ ok: true, answer: photo } as const);
        }),
      removeMember: (workspaceId, userId) =>
        Effect.sync(() => {
          service.reads.push(`remove:${workspaceId}:${userId}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;

          const remaining = (service.members[workspaceId] ?? []).filter(
            (member) => member.userId !== userId,
          );

          service.members[workspaceId] = remaining;

          return { ok: true, answer: remaining } as const;
        }),
      changeRole: (workspaceId, userId, role) =>
        Effect.sync(() => {
          service.reads.push(`role:${workspaceId}:${userId}:${role}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;

          const given =
            role === WORKSPACE_ROLE.ADMIN ? WORKSPACE_ROLE.ADMIN : WORKSPACE_ROLE.MEMBER;

          const changed = (service.members[workspaceId] ?? []).map((member) =>
            member.userId === userId ? { ...member, role: given } : member,
          );

          service.members[workspaceId] = changed;

          return { ok: true, answer: changed } as const;
        }).pipe(Effect.tap(() => service.roleAnswered)),
      transfer: (workspaceId, userId) =>
        Effect.sync(() => {
          service.reads.push(`transfer:${workspaceId}:${userId}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;

          const handedOver = (service.members[workspaceId] ?? []).map((member) => ({
            ...member,
            role:
              member.userId === userId
                ? WORKSPACE_ROLE.OWNER
                : member.role === WORKSPACE_ROLE.OWNER
                  ? WORKSPACE_ROLE.ADMIN
                  : member.role,
          }));

          service.members[workspaceId] = handedOver;
          service.memberships = service.memberships.map((each) =>
            each.id === workspaceId ? { ...each, role: WORKSPACE_ROLE.ADMIN } : each,
          );

          return { ok: true, answer: handedOver } as const;
        }),
      invite: (workspaceId, email, role) =>
        Effect.sync(() => {
          service.reads.push(`invite:${workspaceId}:${email}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;

          const made: WorkspaceInvitation = {
            id: `inv-${email}`,
            email,
            role: role === WORKSPACE_ROLE.ADMIN ? WORKSPACE_ROLE.ADMIN : WORKSPACE_ROLE.MEMBER,
            expiresAt: "2026-10-16T12:00:00.000Z",
            acceptUrl: `https://vespin.dev/accept-invitation.html?id=inv-${email}`,
          };

          service.invitations[workspaceId] = [...(service.invitations[workspaceId] ?? []), made];

          return { ok: true, answer: made } as const;
        }),
      inviteBatch: (workspaceId, emails, role) =>
        Effect.sync(() => {
          service.reads.push(`inviteBatch:${workspaceId}:${emails.join(",")}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;

          const invitations: WorkspaceInvitation[] = emails.map((email) => ({
            id: `inv-${email}`,
            email,
            role: role === WORKSPACE_ROLE.ADMIN ? WORKSPACE_ROLE.ADMIN : WORKSPACE_ROLE.MEMBER,
            expiresAt: "2026-10-16T12:00:00.000Z",
            acceptUrl: `https://vespin.dev/accept-invitation.html?id=inv-${email}`,
          }));

          service.invitations[workspaceId] = [
            ...(service.invitations[workspaceId] ?? []),
            ...invitations,
          ];

          return { ok: true, answer: { invitations, refused: [] } } as const;
        }),
      cancelInvitation: (workspaceId, invitationId) =>
        Effect.sync(() => {
          service.reads.push(`cancel:${workspaceId}:${invitationId}`);

          const pending = (service.invitations[workspaceId] ?? []).filter(
            (one) => one.id !== invitationId,
          );

          service.invitations[workspaceId] = pending;

          return { ok: true, answer: pending } as const;
        }),
      leave: (workspaceId) =>
        Effect.sync(() => {
          service.reads.push(`leave:${workspaceId}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;
          service.memberships = service.memberships.filter((each) => each.id !== workspaceId);

          return { ok: true, answer: workspaceId } as const;
        }),
      delete: (workspaceId) =>
        Effect.sync(() => {
          service.reads.push(`delete:${workspaceId}`);

          if (service.notPermitted) return NOT_PERMITTED_WORKSPACE;
          service.memberships = service.memberships.filter((each) => each.id !== workspaceId);

          return { ok: true, answer: workspaceId } as const;
        }),
    },
    pinRepository: (repository, pinned) =>
      Effect.andThen(
        Effect.sync((): TaskCallResult<RepositoryPinsWritten, WriteUntaken> => {
          if (service.pinsFail) return { ok: false, failure: WRITE_UNTAKEN.REFUSED };
          const others = service.pins.filter((pin) => pin.repository !== repository);
          const standing = service.pins.find((pin) => pin.repository === repository);
          service.pins = pinned
            ? [standing ?? { repository, pinnedAt: MARKED_AT + service.pins.length }, ...others]
            : others;
          const txid = service.pinTxid;

          return {
            ok: true,
            answer: { pins: service.pins, ...(txid === undefined ? undefined : { txid }) },
          };
        }),
        (answer) => Effect.as(service.pinAnswered, answer),
      ),
    writeTaskSection: (write) =>
      Effect.sync((): TaskCallResult<TaskSectionsWritten, WriteUntaken> => {
        service.sectionWrites.push(write);
        const { sections } = service;

        return write.kind === service.sectionRefused || sections === undefined
          ? { ok: false, failure: WRITE_UNTAKEN.REFUSED }
          : { ok: true, answer: sections };
      }).pipe(Effect.tap(() => service.sectionAnswered)),
    edit: (taskId, edit, key) =>
      Effect.sync((): TaskCallResult<DescriptionEditAnswer, EditFailure> => {
        service.editKeys.push(key);

        if (service.editUntaken !== undefined) {
          return { ok: false, failure: service.editUntaken, cause: service.editCause };
        }

        if (service.editAnswer !== undefined) return { ok: true, answer: service.editAnswer };
        const found = service.tasks.find((candidate) => candidate.id === taskId);

        if (found === undefined) return { ok: false, failure: TASK_CALL_FAILURE.NOT_FOUND };
        const outcome = applyDocumentEdit(found.description.body, edit);

        if ("conflict" in outcome) return { ok: true, answer: outcome };

        const edited = {
          ...found,
          updatedAt: EDITED_AT,
          description: {
            ...found.description,
            body: outcome.applied,
          },
          lastEdit: { actor: DESCRIPTION_ACTOR.DEVELOPER, at: EDITED_AT, duringCall: false },
        };

        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? edited : candidate,
        );
        const txid = service.editTxid;

        return {
          ok: true,
          answer: { task: edited, ...(txid === undefined ? undefined : { txid }) },
        };
      }).pipe(Effect.tap(() => service.editAnswered)),
    readFile: (_taskId, window) =>
      Effect.sync(() => answeredTo(service.files[window.path], window)),
    readTree: (_taskId, folder) => Effect.sync(() => service.folders[folder.path]),
    readSkills: (taskId) =>
      Effect.sync(() => {
        service.reads.push(`skills:${taskId}`);

        return service.skills[taskId];
      }),
    linkPreview: () => Effect.succeed(LINK_PREVIEW_UNANSWERED),
    readRepositoryFile: (place, window) =>
      Effect.sync(() =>
        answeredTo(
          service.places[place.workspaceId]?.[place.repository]?.files[window.path],
          window,
        ),
      ),
    readRepositoryTree: (place, folder) =>
      Effect.sync(
        () => service.places[place.workspaceId]?.[place.repository]?.folders[folder.path],
      ),
    readRepositorySkills: (place) =>
      Effect.sync(() =>
        place.repository === undefined
          ? undefined
          : service.places[place.workspaceId]?.[place.repository]?.skills,
      ),
    readRepositoryPullRequest: (place, number) =>
      Effect.gen(function* () {
        if (service.pullRequestGate !== undefined) yield* Deferred.await(service.pullRequestGate);

        if (service.pullRequestQuota !== undefined) {
          if (service.pullRequestQuota === 0) return undefined;
          service.pullRequestQuota -= 1;
        }

        return service.pullRequests[place.workspaceId]?.[place.repository]?.get(number);
      }),
    readRepositoryIssue: (place, number) =>
      Effect.sync(() => service.issues[place.workspaceId]?.[place.repository]?.get(number)),
    openBrowserTab: () => Effect.succeed({ failure: BROWSER_TAB_OPEN_FAILURE.UNANSWERED }),
    // SAFETY: the stand-in answers each declared read in the shape its declaration names.
    liveRead: ((
      read: { readonly name: string },
      params: {
        readonly id: string;
        readonly workspaceId?: string;
        readonly personId?: string;
        readonly beforeAt?: string;
        readonly beforeId?: string;
        readonly page?: string;
        readonly query?: string;
        readonly userId?: string;
        readonly sync?: string;
      },
      poll?: { readonly after?: string | undefined },
    ) =>
      Effect.suspend((): Effect.Effect<unknown> => {
        if (read.name === TASK_LIST_READ.name) return service.listLive(params.userId, params.sync);

        if (read.name === TASK_ROWS_READ.name) {
          service.reads.push(`task-rows:${params.id}`);

          if (service.taskRowsFail) return Effect.succeed(UNANSWERED_LIVE);
          const answered = service.taskRowsAnswered.get(params.id ?? "") ?? Effect.void;

          const now = (): SetRows => {
            const ofAgent = service.taskRowAgents.find((each) => each.id === params.id)?.taskId;

            const tasks = service.tasks.filter(
              (each) => each.id === params.id || each.id === ofAgent,
            );

            const taskIds = new Set(tasks.map((each) => each.id));

            return {
              tasks: tasks.map(rowOfTask),
              agents: service.taskRowAgents.filter(
                (each) =>
                  each.id === params.id || (each.taskId !== null && taskIds.has(each.taskId)),
              ),
            };
          };

          if (params.sync !== undefined) {
            const { sync } = params;

            return followedSet(
              read.name,
              params.id,
              sync,
              now,
              sync === "" ? answered : Effect.void,
            );
          }

          const rows = polledLive<"tasks" | "agents">(["tasks", "agents"]);
          rows.set(now());

          return Effect.as(answered, rows.first());
        }

        if (read.name === TASK_RELATIONS_READ.name) {
          service.reads.push(`task-relations:${params.id}`);

          if (service.taskRowsFail) return Effect.succeed(UNANSWERED_LIVE);

          const now = (): SetRows => {
            const of = service.tasks.find((each) => each.id === params.id);

            const related = new Set([
              ...(of?.parentTaskId === undefined ? [] : [of.parentTaskId]),
              ...(of?.blockedBy ?? []),
              ...(of?.blocks ?? []),
            ]);

            return {
              tasks: service.tasks
                .filter((each) => related.has(each.id) || each.parentTaskId === params.id)
                .map(rowOfTask),
              agents: [],
            };
          };

          if (params.sync !== undefined) return followedSet(read.name, params.id, params.sync, now);
          const rows = polledLive<"tasks" | "agents">(["tasks", "agents"]);
          rows.set(now());

          return Effect.succeed(rows.first());
        }

        if (read.name === TASK_SEARCH_READ.name) {
          const query = params.query?.toLowerCase() ?? "";
          const rows = polledLive<"tasks" | "agents">(["tasks", "agents"]);
          rows.set({
            tasks: service.tasks
              .filter((each) => each.name.toLowerCase().includes(query))
              .map(rowOfTask),
            agents: [],
          });

          return Effect.succeed(rows.first());
        }

        if (read.name === TASK_PAGE_READ.name) {
          service.reads.push(`task-page:${params.workspaceId}`);

          if (service.settledPageFails && (params.sync ?? "") === "") {
            return Effect.succeed(UNANSWERED_LIVE);
          }

          const beforeAt = params.beforeAt === undefined ? undefined : Number(params.beforeAt);
          const beforeId = params.beforeId ?? "";

          const below = (each: Task) =>
            beforeAt === undefined ||
            each.updatedAt < beforeAt ||
            (each.updatedAt === beforeAt && each.id < beforeId);

          const now = (): SetRows => ({
            tasks: service.tasks
              .filter(
                (each) =>
                  each.workspaceId === params.workspaceId &&
                  (each.status === TASK_STATUS.DONE || each.status === TASK_STATUS.CANCELED) &&
                  below(each),
              )
              .toSorted((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? 1 : -1))
              .map(rowOfTask),
            agents: [],
          });

          const bound = (rows: SetRows): SetRows => ({
            ...rows,
            tasks: rows.tasks.slice(0, SETTLED_PAGE_SIZE),
          });

          if (params.sync !== undefined) {
            return followedSet(
              read.name,
              params.workspaceId ?? "",
              params.sync,
              now,
              Effect.void,
              bound,
            );
          }

          const rows = polledLive<"tasks" | "agents">(["tasks", "agents"]);
          const delay = service.setsDelayed;
          const delayed = delay?.read === read.name && delay.id === params.workspaceId;

          if (delayed) service.setsDelayed = undefined;

          return Effect.map(delayed ? delay.until : Effect.void, () => {
            rows.set(bound(now()));

            return rows.first();
          });
        }

        if (read.name === PERSON_PAGE_READ.name) {
          service.reads.push(`person-page:${params.personId}`);

          const personRows = (bounded: boolean): SetRows => {
            const newest = (a: Task, b: Task) => b.updatedAt - a.updatedAt;

            const assigned = service.tasks
              .filter(
                (each) =>
                  each.workspaceId === params.workspaceId &&
                  each.assignee?.userId === params.personId,
              )
              .toSorted(newest);

            const started = service.taskRowAgents
              .filter((each) => each.starterId === params.personId && each.archivedAt === null)
              .toSorted((a, b) => b.createdAt - a.createdAt);

            const onPage = new Set([
              ...(bounded ? assigned.slice(0, PERSON_PAGE_TASKS) : assigned).map((each) => each.id),
              ...(bounded ? started.slice(0, PERSON_PAGE_AGENTS) : started).flatMap(
                (each) => each.taskId ?? [],
              ),
            ]);

            return {
              counts: [
                {
                  personId: params.personId,
                  assigned: assigned.length,
                  created: 0,
                  agents: started.length + service.personHiddenAgents,
                },
              ],
              tasks: service.tasks
                .filter((each) => onPage.has(each.id))
                .toSorted(newest)
                .map((each) => ({
                  ...rowOfTask(each),
                  assigneeId: each.assignee?.userId ?? null,
                  assigneeName: each.assignee?.name ?? null,
                })),
              agents: service.taskRowAgents.filter(
                (each) => each.taskId !== null && onPage.has(each.taskId),
              ),
            };
          };

          const now = () => personRows(false);
          const bound = () => personRows(true);

          if (params.sync !== undefined) {
            return followedSet(
              read.name,
              params.personId ?? "",
              params.sync,
              now,
              Effect.void,
              bound,
            );
          }

          const rows = polledLive<"counts" | "tasks" | "agents">(["counts", "tasks", "agents"]);
          const whole = bound();
          rows.set({ counts: whole.counts ?? [], tasks: whole.tasks, agents: whole.agents });

          return Effect.succeed(rows.first());
        }

        if (read.name === SIDEBAR_READ.name) {
          if (poll === undefined) service.reads.push("sidebar-live");

          return asked(live.sidebar, poll !== undefined, poll?.after);
        }

        const followed = liveOf(read.name, params, poll !== undefined, poll?.after);

        if (followed !== undefined) return followed;

        const gone =
          read.name === TASK_RECORD_READ.name &&
          !service.tasks.some((each) => each.id === params.id);

        return Effect.succeed(gone ? NOT_FOUND_LIVE : UNANSWERED_LIVE);
      })) as TasksClient["liveRead"],
    listLive: (_userId, sync) =>
      Effect.suspend((): Effect.Effect<unknown> => {
        if (sync === undefined) return Effect.succeed(live.list.first());

        const beside = () =>
          service.liveSince === undefined ? undefined : { liveSince: service.liveSince };

        if (sync === "") service.liveListReads += 1;

        if (sync === "" || !listAt.has(sync)) {
          const whole = live.list.first();

          return Effect.succeed(
            "failure" in whole ? whole : { ...listBySyncId(whole, undefined, listAt), ...beside() },
          );
        }

        return Effect.map(live.list.poll(sync), (answer) =>
          "failure" in answer ? answer : { ...listBySyncId(answer, sync, listAt), ...beside() },
        );
      }),
    open: (taskId) =>
      Effect.sync((): TaskCallResult<Task, TaskCallFailure> => {
        service.reads.push(`open:${taskId}`);

        if (service.opensUnanswered > 0) {
          service.opensUnanswered -= 1;

          return { ok: false, failure: TASK_CALL_FAILURE.UNANSWERED };
        }

        const found = service.tasks.find((candidate) => candidate.id === taskId);

        return found === undefined
          ? { ok: false, failure: TASK_CALL_FAILURE.NOT_FOUND }
          : { ok: true, answer: found };
      }),
    create: (request, key) =>
      Effect.sync(() => {
        service.createKeys.push(key);
        service.createRequests.push(request);

        return service.createAnswer;
      }),
    repositories: (workspaceId) =>
      Effect.sync(() => {
        service.reads.push(
          workspaceId === undefined ? "repositories" : `repositories:${workspaceId}`,
        );

        return service.repositoriesAnswer;
      }),
    setRepository: (taskId, repository) =>
      Effect.sync((): TaskCallResult<TaskWritten, RepositoryCallFailure> => {
        if (service.repositoryUnreachable) {
          return { ok: false, failure: TASK_CALL_FAILURE.REPOSITORY_NOT_REACHABLE };
        }

        const found = service.tasks.find((candidate) => candidate.id === taskId);

        if (found === undefined) return { ok: false, failure: TASK_CALL_FAILURE.UNANSWERED };
        const changed = { ...found, repository };
        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? changed : candidate,
        );
        const txid = service.repositoryTxid;

        return {
          ok: true,
          answer: { task: changed, ...(txid === undefined ? undefined : { txid }) },
        };
      }),
    move: (taskId, workspaceId) =>
      writeGated((): TaskCallResult<TaskWritten, TaskCallFailure> => {
        const found = service.tasks.find((candidate) => candidate.id === taskId);

        if (found === undefined) return { ok: false, failure: TASK_CALL_FAILURE.NOT_FOUND };
        const moved = { ...found, workspaceId };
        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? moved : candidate,
        );

        return { ok: true, answer: { task: moved } };
      }),
    block: (taskId, change) =>
      Effect.sync((): TaskCallResult<TaskWritten, BlockCallFailure> => {
        const found = service.tasks.find((candidate) => candidate.id === taskId);

        if (found === undefined) return { ok: false, failure: TASK_CALL_FAILURE.NOT_FOUND };
        const blocked = { ...found, blockedBy: [...(found.blockedBy ?? []), change.taskId] };
        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? blocked : candidate,
        );

        return { ok: true, answer: { task: blocked } };
      }),
    follow: (taskId) =>
      followersWrite(taskId, (followers) =>
        followers.some((each) => each.userId === READER_ID)
          ? followers
          : [...followers, { userId: READER_ID, assignee: false, machines: false }],
      ),
    unfollow: (taskId) =>
      followersWrite(taskId, (followers) => followers.filter((each) => each.userId !== READER_ID)),
    followerMachines: () => Effect.die("no follower's machines read in this suite"),
    setFollowerMachines: (taskId, machines) =>
      followersWrite(taskId, (followers) =>
        followers.map((each) => (each.userId === READER_ID ? { ...each, machines } : each)),
      ),
    addFollower: (taskId, userId) =>
      followersWrite(taskId, (followers) =>
        followers.some((each) => each.userId === userId)
          ? followers
          : [...followers, { userId, assignee: false, machines: false }],
      ),
    removeFollower: (taskId, userId) =>
      followersWrite(taskId, (followers) => followers.filter((each) => each.userId !== userId)),
    setParent: (taskId, { parentTaskId }) =>
      Effect.sync((): TaskCallResult<TaskWritten, ParentCallFailure> => {
        const found = service.tasks.find((candidate) => candidate.id === taskId);

        if (found === undefined) return { ok: false, failure: TASK_CALL_FAILURE.NOT_FOUND };
        const { parentTaskId: _standingParent, ...rest } = found;
        const parented = parentTaskId === null ? rest : { ...rest, parentTaskId };
        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? parented : candidate,
        );

        return { ok: true, answer: { task: parented } };
      }),
    changeRelation: (taskId, { taskId: otherId }) =>
      Effect.sync((): TaskCallResult<TaskWritten, RelationCallFailure> => {
        const found = service.tasks.find((candidate) => candidate.id === taskId);

        if (found === undefined) return { ok: false, failure: TASK_CALL_FAILURE.NOT_FOUND };

        if (service.relationFails) return { ok: false, failure: TASK_CALL_FAILURE.UNANSWERED };

        const moved = {
          ...found,
          blockedBy: (found.blockedBy ?? []).filter((id) => id !== otherId),
          parentTaskId: otherId,
        };

        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? moved : candidate,
        );

        return { ok: true, answer: { task: moved } };
      }).pipe(Effect.tap(() => service.relationAnswered)),
    rename: (taskId, { name }, key) =>
      Effect.sync((): TaskCallResult<TaskWritten, WriteUntaken> => {
        service.renameKeys.push(key);

        if (service.renameUntaken !== undefined)
          return { ok: false, failure: service.renameUntaken };
        const found = service.tasks.find((candidate) => candidate.id === taskId);

        if (found === undefined) return { ok: false, failure: WRITE_UNTAKEN.REFUSED };

        const renamed = {
          ...found,
          name,
          description: { ...found.description, body: `# ${name}` },
        };

        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? renamed : candidate,
        );

        return { ok: true, answer: { task: renamed } };
      }),
    setStanding: (taskId, { assigneeId, managerAgentId, ...standing }) =>
      writeGated((): TaskCallResult<TaskWritten, WriteUntaken> => {
        const found = service.tasks.find((candidate) => candidate.id === taskId);

        if (found === undefined) return { ok: false, failure: WRITE_UNTAKEN.REFUSED };
        const { assignee: _standingAssignee, ...rest } = found;

        const assigned =
          assigneeId === undefined
            ? { ...found, ...standing }
            : assigneeId === null
              ? { ...rest, ...standing }
              : { ...rest, ...standing, assignee: { userId: assigneeId, name: "Ada Lovelace" } };

        const { manager: _standingManager, ...unmanaged } = assigned;

        const changed =
          managerAgentId === undefined
            ? assigned
            : managerAgentId === null
              ? unmanaged
              : { ...unmanaged, manager: { ...FAKE_MANAGER, agentId: managerAgentId } };

        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? changed : candidate,
        );

        return { ok: true, answer: { task: changed } };
      }),
    mark: (taskId, { pinned }, key) =>
      Effect.sync((): TaskCallResult<TaskWritten, WriteUntaken> => {
        service.markKeys.push(key);

        if (service.markUntaken !== undefined) return { ok: false, failure: service.markUntaken };
        const found = service.tasks.find((candidate) => candidate.id === taskId);

        if (found === undefined || service.markFails) {
          return { ok: false, failure: WRITE_UNTAKEN.REFUSED };
        }

        const { pinnedAt, ...rest } = found;
        const pin = pinned === undefined ? pinnedAt : pinned ? MARKED_AT : undefined;

        const marked = {
          ...rest,
          ...(pin === undefined ? undefined : { pinnedAt: pin }),
        };

        service.tasks = service.tasks.map((candidate) =>
          candidate.id === taskId ? marked : candidate,
        );
        const txid = service.markTxid;

        return {
          ok: true,
          answer: { task: marked, ...(txid === undefined ? undefined : { txid }) },
        };
      }).pipe(Effect.tap(() => service.markAnswered)),
    delete: (taskId) =>
      Effect.sync(() => {
        if (service.deleteFails) return undefined;
        service.tasks = service.tasks.filter((candidate) => candidate.id !== taskId);

        return {};
      }).pipe(Effect.tap(() => service.deleteAnswered)),
  };

  return service;
}

const context = { client: { clientId: "desktop", role: GATEWAY_CLIENT_ROLE.OPERATOR } };

const nextPoll = (settled: Effect.Effect<void>) =>
  Effect.andThen(settled, Effect.andThen(TestClock.adjust(Duration.millis(500)), settled));

export function subject(
  service: FakeService,
  options: {
    signedIn?: boolean;
    sendsNetwork?: boolean;
    accountId?: () => string | undefined;
    pool?: EntityPool;
    modelsMoved?: Effect.Effect<void>;
    held?: HeldKeptStore;
    drafts?: DraftStore;
    syncs?: boolean;
  } = {},
) {
  return Effect.gen(function* () {
    const pushed: [GatewayEventKind | LiveRead, WireValue][] = [];
    const told: ListedTasksView[] = [];
    const events: { readonly kind: string; readonly payload: WireValue }[] = [];

    const waiters: {
      wanted: (view: ListedTasksView) => boolean;
      seen: Deferred.Deferred<ListedTasksView>;
    }[] = [];

    const focus = yield* windowFocus;
    const kept = yield* keptContent(KEPT_CONTENT_CHARACTERS);
    const pool = options.pool ?? (yield* entityPool());
    const accountId = options.accountId ?? (() => "user-dana");
    const account = { capabilitiesActive: () => options.signedIn ?? true };

    const kernel = {
      runMode: { sendsNetwork: options.sendsNetwork ?? true },
      now: () => 0,
      createId: () => INVITES,
      emit: recordingEmit((kind, payload) => {
        if (kind === GATEWAY_EVENT.LIVE_READ_CHANGED) {
          // SAFETY: a live follow's slice is told as its name and the slice whole (`liveTold`).
          const { read, held } = payload as { read: LiveRead; held: WireValue };
          pushed.push([read, held]);
          events.push({ kind: read, payload: held });

          return;
        }

        if (kind !== GATEWAY_EVENT.TASKS_CHANGED) {
          pushed.push([kind, payload]);
          events.push({ kind, payload });

          return;
        }

        const read = readEither(listedTasksViewSchema)(payload);
        assert.ok(Result.isSuccess(read), "the planning event carries a view");
        told.push(read.success);

        for (const waiter of waiters) {
          if (waiter.wanted(read.success))
            Deferred.doneUnsafe(waiter.seen, Effect.succeed(read.success));
        }
      }),
    };

    const member = () => ({ userId: options.accountId?.() ?? "user-dana", name: "Dana" });

    const tasks = yield* composeTasks({
      kernel,
      recordProductEvent: () => undefined,
      account,
      client: service,
      accountId,
      member,
      kept,
      focus,
      pool,
      offlineRefused: { clear: () => undefined },
      held: options.held,
      drafts: options.drafts,
      syncs: () => options.syncs === true,
    }).pipe(Effect.provide(noNetwork));

    const workspaces = yield* composeWorkspaces({
      kernel,
      account,
      client: service,
      accountId,
      member,
      kept,
      focus,
      pool,
      githubMoved: Effect.void,
      modelsMoved: options.modelsMoved ?? Effect.void,
      recordProductEvent: () => undefined,
      tasks: tasks.workspaces,
      held: options.held,
    }).pipe(Effect.provide(noNetwork));

    yield* tasks.link({ workspacesRefreshed: workspaces.refreshed });
    const open = Effect.all([workspaces.laid, tasks.open, workspaces.open], { discard: true });
    const reset = Effect.andThen(workspaces.reset, tasks.reset);
    function call<Name extends TasksActName>(
      act: Name,
      input: ActInput<(typeof TASKS_ACTS)[Name]>,
    ): Effect.Effect<ActOutput<(typeof TASKS_ACTS)[Name]>>;
    function call(method: GatewayMethod, params?: WireRecord): Effect.Effect<unknown>;
    function call(
      name: TasksActName | GatewayMethod,
      params: ActInput<(typeof TASKS_ACTS)[TasksActName]> | WireRecord = {},
    ) {
      const acts: HostActTable<typeof TASKS_ACTS> = { ...tasks.acts, ...workspaces.acts };

      if (name in acts) {
        // SAFETY: the overloads pair each act's name with its own input.
        const handler = acts[name as TasksActName] as (
          input: typeof params,
        ) => Effect.Effect<unknown, unknown>;

        return Effect.orDie(handler(params));
      }

      // SAFETY: a method name either side answers is one of the Gateway's.
      const handler =
        tasks.methods[name as GatewayMethod] ?? workspaces.methods[name as GatewayMethod];

      assert.ok(handler, `no handler for ${name}`);

      // SAFETY: a Gateway method is called with a record, as its overload takes.
      return Effect.orDie(handler(params as WireRecord, context));
    }

    const windowHolds = yield* FiberMap.make<WindowHold>();

    const followOf = <Name extends keyof typeof TASKS_FOLLOWS>(name: Name) =>
      // SAFETY: every Tasks follow's handler holds and asks again by its own key, which the overloads below pair with its name.
      tasks.acts[name] as {
        readonly hold: (
          key: FollowKey<(typeof TASKS_FOLLOWS)[Name]>,
        ) => Effect.Effect<void, never, Scope.Scope>;
        readonly retry?: (key: FollowKey<(typeof TASKS_FOLLOWS)[Name]>) => Effect.Effect<void>;
      };

    const follow = <Name extends keyof typeof TASKS_FOLLOWS>(
      name: Name,
      key: FollowKey<(typeof TASKS_FOLLOWS)[Name]>,
    ) =>
      Effect.asVoid(
        FiberMap.run(
          windowHolds,
          windowHoldOf(name, key),
          Effect.scoped(Effect.andThen(followOf(name).hold(key), Effect.never)),
          { onlyIfMissing: true },
        ),
      );

    const unfollow = <Name extends keyof typeof TASKS_FOLLOWS>(
      name: Name,
      key: FollowKey<(typeof TASKS_FOLLOWS)[Name]>,
    ) => FiberMap.remove(windowHolds, windowHoldOf(name, key));

    const retry = <Name extends keyof typeof TASKS_FOLLOWS>(
      name: Name,
      key: FollowKey<(typeof TASKS_FOLLOWS)[Name]>,
    ) => followOf(name).retry?.(key) ?? Effect.void;

    const act = <Name extends keyof typeof WORKSPACE_ACTS>(
      name: Name,
      input: ActInput<(typeof WORKSPACE_ACTS)[Name]>,
    ) => {
      const workspaceActs: HostActTable<typeof WORKSPACE_ACTS> = workspaces.acts;
      // SAFETY: a workspace act is a plain act, never a live follow, so its handler is an `ActHandler`, which a name not yet known cannot narrow to.
      const handler = workspaceActs[name] as ActHandler<(typeof WORKSPACE_ACTS)[Name]>;

      return Effect.orDie(
        Effect.catchIf(
          handler(input),
          (error): error is ActRefused => error instanceof ActRefused,
          (refused) =>
            Effect.succeed({ refused: refused.sentence ?? WORKSPACE_ACTS[name].refusal }),
        ),
      );
    };

    const last = () => told.at(-1);

    const viewWhere = (wanted: (view: ListedTasksView) => boolean) =>
      Effect.gen(function* () {
        const seen = yield* Deferred.make<ListedTasksView>();
        waiters.push({ wanted, seen });

        return yield* Deferred.await(seen);
      });

    const viewLands = (wanted: (view: ListedTasksView) => boolean) =>
      Effect.map(Deferred.make<ListedTasksView>(), (seen) => {
        waiters.push({ wanted, seen });

        return Deferred.await(seen);
      });

    const settled = Effect.gen(function* () {
      for (let tick = 0; tick < 200; tick += 1) yield* Effect.yieldNow;
    });

    const listed = (agents: readonly unknown[] = []) =>
      Effect.gen(function* () {
        service.live.list.set({ tasks: service.tasks.map(rowOfTask), agents, issues: [] });
        yield* nextPoll(settled);
      });

    const holdDescription = (taskId: string) => follow("TASKS_HELD_FOLLOW", { taskId });

    const openTask = (taskId: string) =>
      Effect.tap(call("TASKS_SELECT", { taskId }), () =>
        Effect.andThen(holdDescription(taskId), settled),
      );

    const descriptions = (): AppHeldTasks => {
      const told = pushed.findLast(([kind]) => kind === LIVE_READ.HELD_TASK);

      // SAFETY: the host tells its held descriptions whole as this event's payload.
      return (told?.[1] ?? NO_KEYS_HELD) as AppHeldTasks;
    };

    const held = (taskId: string): AppHostRead<HeldTask> | undefined => descriptions()[taskId];

    const description = (taskId: string): Task | undefined => {
      const rows = held(taskId)?.rows;

      return rows !== undefined && "task" in rows ? rows.task : undefined;
    };

    return {
      tasks,
      workspaces,
      open,
      reset,
      call,
      act,
      follow,
      unfollow,
      retry,
      told,
      pushed,
      events,
      last,
      viewWhere,
      viewLands,
      listed,
      settled,
      openTask,
      focus,
      holdDescription,
      descriptions,
      held,
      description,
    };
  });
}

class WindowHold extends Data.Class<{
  readonly name: string;
  readonly [field: string]: WireBoundaryInput;
}> {}

function windowHoldOf<Key extends Readonly<Record<string, WireBoundaryInput>>>(
  name: string,
  key: Key,
): WindowHold {
  return new WindowHold({ ...key, name });
}

export const followSettled = Effect.repeat(
  Effect.andThen(
    Effect.yieldNow,
    Effect.promise(() => Promise.resolve()),
  ),
  { times: 20 },
);

export const answered = (set: () => void) =>
  Effect.andThen(
    Effect.sync(set),
    Effect.andThen(
      followSettled,
      Effect.andThen(TestClock.adjust(Duration.millis(500)), followSettled),
    ),
  );

function planRow(id: string, name: string) {
  return {
    id,
    workspaceId: "workspace-personal",
    name,
    repository: null,
    ownerId: "user-dana",
    ownerName: "Dana",
    pinnedAt: null,
    pinPosition: null,
    archivedAt: null,
    createdAt: 1_000,
    updatedAt: 2_000,
    assigneeId: null,
    assigneeName: null,
    status: TASK_STATUS.TODO,
    priority: TASK_PRIORITY.NONE,
    number: 1,
  };
}

export function rowOfTask(each: Task) {
  return {
    ...planRow(each.id, each.name),
    workspaceId: each.workspaceId,
    repository: each.repository,
    createdAt: each.createdAt,
    updatedAt: each.updatedAt,
    status: each.status ?? TASK_STATUS.TODO,
    priority: each.priority ?? TASK_PRIORITY.NONE,
    parentTaskId: each.parentTaskId ?? null,
    blockedBy: each.blockedBy ?? [],
    blocks: each.blocks ?? [],
    assigneeId: each.assignee?.userId ?? null,
    assigneeName: each.assignee?.name ?? null,
    ...(each.manager === undefined
      ? undefined
      : {
          managerAgentId: each.manager.agentId,
          managerName: each.manager.name,
          managerFace: each.manager.face,
        }),
  };
}
