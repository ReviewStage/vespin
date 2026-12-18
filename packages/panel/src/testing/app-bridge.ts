import { ORPCError } from "@orpc/client";
import { signedInAccountId } from "@repo/credentials/snapshot";
import type { ViewChoiceWriteParams, ViewChoiceWrittenView } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  type ListedApart,
  type ListedTasksView,
  listedApart,
  type TasksView,
} from "@repo/features/tasks-view";
import type { AppStateDelivery, AppStateRead, AppStateSnapshot } from "@repo/host/app-state";
import type { AppBridge } from "@repo/host/bridge";
import {
  ACCOUNT_ASK_ACT_KIND,
  ACT_ERROR,
  type ActPortClient,
  AGENT_ACT_KIND,
  AGENT_INBOX_ACT_KIND,
  AUTOMATION_ACT_KIND,
  actContract,
  CHAPTERS_ACT_KIND,
  INSTALLED_SKILL_ACT_KIND,
  INTEGRATION_ACT_KIND,
  POOL_ACT_KIND,
  type PortActKind,
  type PortActPayload,
  type PortActResult,
  PULL_REQUEST_ACT_KIND,
  TASKS_ACT_KIND,
  WORKSPACE_ACT_KIND,
} from "@repo/host/contract";
import type { WireBoundaryInput } from "@repo/wire";
import { Record } from "effect";
import { installActPortClient, installAppBridge } from "../app-bridge.js";
import { drawAhead } from "../use-app-state.js";
import { testQueryClientNow } from "./copy-feedback.js";

let answering: Partial<AppBridge> = {};
let answeringPort: Partial<FakeActPort> = {};

function heldApart(written: TasksView): ListedApart {
  // SAFETY: a test writes the task list's lists into its documents' tasks slice (`ListedAppState`), which this is where it does.
  const listed = written as Partial<ListedTasksView> & TasksView;

  return listedApart({ ...listed, tasks: listed.tasks ?? [] });
}

function withListsBeside(read: AppStateRead): AppStateRead {
  if (read.taskList !== undefined) return read;
  const { tasks, lists } = heldApart(read.tasks);

  return { ...read, tasks, taskList: lists };
}

function withRowsBeside(delivery: AppStateDelivery): AppStateDelivery {
  const whole = delivery.entries.tasks;

  if (delivery.taskList !== undefined || whole === undefined) return delivery;
  const { tasks, lists } = heldApart(whole);

  return {
    ...delivery,
    entries: { ...delivery.entries, tasks },
    taskList: { version: delivery.version, whole: lists },
  };
}

function withTaskLists(calls: Partial<AppBridge>): Partial<AppBridge> {
  const { onAppState, requestAppState } = calls;

  return {
    ...calls,
    ...(requestAppState === undefined
      ? undefined
      : {
          requestAppState: () => requestAppState().then(withListsBeside),
        }),
    ...(onAppState === undefined
      ? undefined
      : {
          onAppState: (listener) => onAppState((delivery) => listener(withRowsBeside(delivery))),
        }),
  };
}

export function fakeAppBridge(calls: Partial<AppBridge>): void {
  answering = calls;
  // SAFETY: a test's window makes only the calls its test answers, and any other is undefined and throws where it is made.
  installAppBridge(withTaskLists(calls) as AppBridge);
}

export function fakeAppBridgeCalls(): Partial<AppBridge> {
  return answering;
}

type HoldKind =
  | typeof AGENT_ACT_KIND.AGENTS_ORIGIN_FOLLOW
  | typeof AGENT_ACT_KIND.AGENTS_SHOWN_FOLLOW
  | typeof AGENT_ACT_KIND.AGENTS_TRANSCRIPT
  | typeof AGENT_ACT_KIND.AGENTS_MANAGER_CHAT_FOLLOW
  | typeof AGENT_ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_FOLLOW
  | typeof AGENT_ACT_KIND.AGENTS_MANAGER_THREADS_FOLLOW
  | typeof AGENT_INBOX_ACT_KIND.AGENTS_INBOX_FOLLOW
  | typeof AGENT_INBOX_ACT_KIND.AGENTS_INBOX_THREAD_OLDER_FOLLOW
  | typeof POOL_ACT_KIND.POOL_ROWS_FOLLOW
  | typeof POOL_ACT_KIND.POOL_THREAD_FOLLOW
  | typeof POOL_ACT_KIND.POOL_TURNS_FOLLOW
  | typeof INTEGRATION_ACT_KIND.INTEGRATIONS_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_PAGES_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_BROWSER_TABS_FOLLOW
  | typeof CHAPTERS_ACT_KIND.CHAPTERS_REPOSITORY_FOLLOW
  | typeof AGENT_ACT_KIND.HOSTS_PRESENCE_FOLLOW
  | typeof AGENT_ACT_KIND.HOSTS_FOLLOW
  | typeof AGENT_ACT_KIND.MACHINES_FOLLOW
  | typeof AGENT_ACT_KIND.AGENTS_MODELS_FOLLOW
  | typeof AGENT_ACT_KIND.AGENTS_WORKSPACE_TOOLS_FOLLOW
  | typeof AGENT_ACT_KIND.AGENTS_PULL_REQUEST_FOLLOW
  | typeof PULL_REQUEST_ACT_KIND.PULL_REQUESTS_PART_FOLLOW
  | typeof INTEGRATION_ACT_KIND.INTEGRATIONS_TOOLS_FOLLOW
  | typeof INTEGRATION_ACT_KIND.MCP_CLIENTS_FOLLOW
  | typeof ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_REPOSITORIES_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_FILE_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_FOLDER_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_PATHS_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_LINK_STANDING_FOLLOW
  | typeof ACCOUNT_ASK_ACT_KIND.GITHUB_TOKEN_FOLLOW
  | typeof ACCOUNT_ASK_ACT_KIND.ALLOWED_COMMANDS_FOLLOW
  | typeof ACCOUNT_ASK_ACT_KIND.MEMORIES_FOLLOW
  | typeof ACCOUNT_ASK_ACT_KIND.VIEW_CHOICES_FOLLOW
  | typeof ACCOUNT_ASK_ACT_KIND.COMPOSER_DRAFTS_FOLLOW
  | typeof INSTALLED_SKILL_ACT_KIND.INSTALLED_SKILLS_FOLLOW
  | typeof AUTOMATION_ACT_KIND.AUTOMATIONS_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_COMMENTS_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_HISTORY_FOLLOW
  | typeof WORKSPACE_ACT_KIND.WORKSPACE_MEMBERS_FOLLOW
  | typeof WORKSPACE_ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW
  | typeof WORKSPACE_ACT_KIND.WORKSPACE_SLACK_CHANNELS_FOLLOW
  | typeof WORKSPACE_ACT_KIND.WORKSPACE_INVITATIONS_FOLLOW
  | typeof WORKSPACE_ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_FOLLOW
  | typeof TASKS_ACT_KIND.TASKS_HELD_FOLLOW;

const QUIET_HOLDS: ReadonlySet<PortActKind> = new Set<HoldKind>([
  AGENT_ACT_KIND.AGENTS_ORIGIN_FOLLOW,
  AGENT_ACT_KIND.AGENTS_SHOWN_FOLLOW,
  AGENT_ACT_KIND.AGENTS_TRANSCRIPT,
  AGENT_ACT_KIND.AGENTS_MANAGER_CHAT_FOLLOW,
  AGENT_ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_FOLLOW,
  AGENT_ACT_KIND.AGENTS_MANAGER_THREADS_FOLLOW,
  AGENT_INBOX_ACT_KIND.AGENTS_INBOX_FOLLOW,
  AGENT_INBOX_ACT_KIND.AGENTS_INBOX_THREAD_OLDER_FOLLOW,
  POOL_ACT_KIND.POOL_ROWS_FOLLOW,
  POOL_ACT_KIND.POOL_THREAD_FOLLOW,
  POOL_ACT_KIND.POOL_TURNS_FOLLOW,
  INTEGRATION_ACT_KIND.INTEGRATIONS_FOLLOW,
  TASKS_ACT_KIND.TASKS_PAGES_FOLLOW,
  TASKS_ACT_KIND.TASKS_BROWSER_TABS_FOLLOW,
  CHAPTERS_ACT_KIND.CHAPTERS_REPOSITORY_FOLLOW,
  AGENT_ACT_KIND.HOSTS_PRESENCE_FOLLOW,
  AGENT_ACT_KIND.HOSTS_FOLLOW,
  AGENT_ACT_KIND.MACHINES_FOLLOW,
  AGENT_ACT_KIND.AGENTS_MODELS_FOLLOW,
  AGENT_ACT_KIND.AGENTS_WORKSPACE_TOOLS_FOLLOW,
  AGENT_ACT_KIND.AGENTS_PULL_REQUEST_FOLLOW,
  PULL_REQUEST_ACT_KIND.PULL_REQUESTS_PART_FOLLOW,
  INTEGRATION_ACT_KIND.INTEGRATIONS_TOOLS_FOLLOW,
  INTEGRATION_ACT_KIND.MCP_CLIENTS_FOLLOW,
  ACCOUNT_ASK_ACT_KIND.PROVIDER_KEYS_FOLLOW,
  TASKS_ACT_KIND.TASKS_REPOSITORIES_FOLLOW,
  TASKS_ACT_KIND.TASKS_FILE_FOLLOW,
  TASKS_ACT_KIND.TASKS_FOLDER_FOLLOW,
  TASKS_ACT_KIND.TASKS_PATHS_FOLLOW,
  TASKS_ACT_KIND.TASKS_LINK_STANDING_FOLLOW,
  ACCOUNT_ASK_ACT_KIND.GITHUB_TOKEN_FOLLOW,
  ACCOUNT_ASK_ACT_KIND.ALLOWED_COMMANDS_FOLLOW,
  ACCOUNT_ASK_ACT_KIND.MEMORIES_FOLLOW,
  ACCOUNT_ASK_ACT_KIND.VIEW_CHOICES_FOLLOW,
  ACCOUNT_ASK_ACT_KIND.COMPOSER_DRAFTS_FOLLOW,
  INSTALLED_SKILL_ACT_KIND.INSTALLED_SKILLS_FOLLOW,
  AUTOMATION_ACT_KIND.AUTOMATIONS_FOLLOW,
  TASKS_ACT_KIND.TASKS_COMMENTS_FOLLOW,
  TASKS_ACT_KIND.TASKS_HISTORY_FOLLOW,
  WORKSPACE_ACT_KIND.WORKSPACE_MEMBERS_FOLLOW,
  WORKSPACE_ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW,
  WORKSPACE_ACT_KIND.WORKSPACE_SLACK_CHANNELS_FOLLOW,
  WORKSPACE_ACT_KIND.WORKSPACE_INVITATIONS_FOLLOW,
  WORKSPACE_ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_FOLLOW,
  TASKS_ACT_KIND.TASKS_HELD_FOLLOW,
]);

export function quietHold<Kind extends HoldKind>(): Promise<PortActResult<Kind>> {
  return heldUntilClosed<Kind>(() => undefined);
}

export function heldUntilClosed<Kind extends HoldKind>(
  closed: () => void,
): Promise<PortActResult<Kind>> {
  const ended = Promise.withResolvers<IteratorReturnResult<undefined>>();

  const close = () => {
    closed();
    ended.resolve({ done: true, value: undefined });
  };

  const stream: AsyncIteratorObject<never, undefined, unknown> = {
    next: () => ended.promise,
    return: async () => {
      close();

      return { done: true, value: undefined };
    },
    [Symbol.asyncIterator]: () => stream,
    [Symbol.asyncDispose]: async () => {
      close();
    },
  };

  // SAFETY: the window reads oRPC's stream as an async iterator alone, which this is.
  return Promise.resolve(stream as PortActResult<Kind>);
}

const NEVER_SETTLED = new Promise<never>(() => undefined);

function drawnViewChoice(write: ViewChoiceWriteParams): Promise<ViewChoiceWrittenView> {
  const { id, key, workspaceId, value } = write;

  const drawn = (snapshot: AppStateSnapshot): AppStateSnapshot => {
    const accountId = signedInAccountId(snapshot.account);

    if (accountId === undefined) return snapshot;
    const held = snapshot[LIVE_READ.VIEW_CHOICES][accountId]?.rows ?? [];
    const others = held.filter((row) => row.key !== key || row.workspaceId !== workspaceId);
    const rows = value === null ? others : [...others, { id, key, workspaceId, value }];

    return {
      ...snapshot,
      [LIVE_READ.VIEW_CHOICES]: { ...snapshot[LIVE_READ.VIEW_CHOICES], [accountId]: { rows } },
    };
  };

  drawAhead(testQueryClientNow(), drawn, NEVER_SETTLED);

  return Promise.resolve({});
}

export function fakeActPort(procedures: Partial<FakeActPort>): void {
  const answered: Partial<FakeActPort> = {
    ...Object.fromEntries([...QUIET_HOLDS].map((kind) => [kind, quietHold])),
    [INTEGRATION_ACT_KIND.INTEGRATIONS_RETRY]: () => Promise.resolve(),
    [AUTOMATION_ACT_KIND.AUTOMATIONS_RETRY]: () => Promise.resolve(),
    [TASKS_ACT_KIND.TASKS_REPOSITORIES_RETRY]: () => Promise.resolve(),
    [ACCOUNT_ASK_ACT_KIND.MEMORIES_RETRY]: () => Promise.resolve(),
    [INSTALLED_SKILL_ACT_KIND.INSTALLED_SKILLS_RETRY]: () => Promise.resolve(),
    [AGENT_ACT_KIND.AGENTS_PULL_REQUEST_RETRY]: () => Promise.resolve(),
    [WORKSPACE_ACT_KIND.WORKSPACE_INTEGRATIONS_RETRY]: () => Promise.resolve(),
    [WORKSPACE_ACT_KIND.WORKSPACE_SLACK_CHANNELS_RETRY]: () => Promise.resolve(),
    [AGENT_ACT_KIND.AGENTS_MODELS_RETRY]: () => Promise.resolve(),
    [AGENT_ACT_KIND.AGENTS_PREFERENCES_RETRY]: () => Promise.resolve(),
    [AGENT_ACT_KIND.AGENTS_TRANSCRIPT_RETRY]: () => Promise.resolve(),
    [POOL_ACT_KIND.POOL_ROWS_RETRY]: () => Promise.resolve(),
    [POOL_ACT_KIND.POOL_THREAD_RETRY]: () => Promise.resolve(),
    [POOL_ACT_KIND.POOL_TURNS_RETRY]: () => Promise.resolve(),
    [ACCOUNT_ASK_ACT_KIND.VIEW_CHOICE_WRITE]: drawnViewChoice,
    ...procedures,
  };

  answeringPort = answered;
  // SAFETY: a test's window calls only the procedures its test answers, and any other is undefined and throws where it is called.
  installActPortClient(answered as ActPortClient);
}

export function fakeActPortCalls(): Partial<FakeActPort> {
  return answeringPort;
}

function refusedOnPort(sentence: string): ORPCError<string, unknown> {
  return new ORPCError(ACT_ERROR.REFUSED, { message: sentence });
}

export type FakeActPort = {
  readonly [Kind in PortActKind]: (payload: PortActPayload<Kind>) => Promise<PortActResult<Kind>>;
};

type PortAct = {
  [Kind in PortActKind]: PortActPayload<Kind> extends undefined
    ? { readonly kind: Kind; readonly payload?: undefined }
    : { readonly kind: Kind; readonly payload: PortActPayload<Kind> };
}[PortActKind];

export type AnyAct = PortAct;

export const FAKE_ANSWER = {
  DONE: "done",
  REFUSED: "refused",
  UNKNOWN_ACT: "unknown-act",
} as const;

export type FakeActAnswer =
  | { readonly status: typeof FAKE_ANSWER.DONE; readonly value: PortActResult<PortActKind> }
  | { readonly status: typeof FAKE_ANSWER.REFUSED; readonly reason: string }
  | { readonly status: typeof FAKE_ANSWER.UNKNOWN_ACT };

export function fakeActs(
  calls: Partial<AppBridge> & {
    readonly act: (request: AnyAct) => Promise<FakeActAnswer>;
  },
): void {
  const { act: answer, ...bridge } = calls;
  fakeAppBridge(bridge);
  const procedures: Partial<FakeActPort> = {};

  const settled = (kind: PortActKind, outcome: FakeActAnswer): PortActResult<PortActKind> => {
    if (outcome.status === FAKE_ANSWER.DONE) return outcome.value;

    if (outcome.status === FAKE_ANSWER.REFUSED) throw refusedOnPort(outcome.reason);
    throw new Error(`Vespin does not know the act ${kind}.`);
  };

  const answered = async (request: PortAct): Promise<PortActResult<PortActKind>> =>
    settled(request.kind, await answer(request));

  for (const kind of Record.keys(actContract)) {
    Object.assign(procedures, {
      [kind]: async (payload: WireBoundaryInput) => {
        // SAFETY: the window paired this payload with this kind, as its own procedure takes it.
        const request = (payload === undefined ? { kind } : { kind, payload }) as PortAct;

        if (!QUIET_HOLDS.has(request.kind)) return answered(request);
        const outcome = await answer(request);

        if (outcome.status === FAKE_ANSWER.DONE) return outcome.value;

        return quietHold();
      },
    });
  }

  fakeActPort({ ...procedures, [ACCOUNT_ASK_ACT_KIND.VIEW_CHOICE_WRITE]: drawnViewChoice });
}
