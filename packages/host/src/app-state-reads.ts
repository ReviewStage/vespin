import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import { agentDefaultOf } from "@repo/features/account-preferences-live";
import {
  type AgentTranscriptKey,
  INBOX_SCOPE_KIND,
  type ManagerChatSending,
} from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import { PRODUCT_READ_STATE, type ProductReadState } from "@repo/features/analytics";
import type { InboxFields, InboxItemReads, InboxRow } from "@repo/features/inbox-digest";
import {
  agentHolder,
  type InboxAgentHolder,
  type InboxAnyHolder,
  type InboxGroup,
  type InboxHolderAgent,
  inboxGroup,
  inboxGroups,
} from "@repo/features/inbox-list-model";
import { inboxInOrder } from "@repo/features/inbox-live";
import { INBOX_SEARCH_PLACE, type InboxSearchPlace } from "@repo/features/inbox-service-search";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { chatAsksByMessage } from "@repo/features/manager-chat-ask";
import type { ManagerThreadsPageView } from "@repo/features/manager-threads-live";
import { MESSAGES_PAGE } from "@repo/features/messages-live";
import { agentName } from "@repo/features/model-label";
import type { ModelChoice, ModelsAnswer } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { SyncSwitch } from "@repo/features/sync-families";
import type { TaskSummary } from "@repo/features/task-wire";
import type { TaskListParts, TasksView } from "@repo/features/tasks-view";
import { HOST_LIVE, TASKS_READ } from "@repo/features/tasks-view";
import { formatInstant } from "@repo/features/time-format";
import { type HostCapability, PULL_REQUEST_OPEN } from "@repo/settings";
import { type AppSettingsView, appSettingsView } from "@repo/settings/wire";
import { Array as Arr, Predicate } from "effect";
import type { ReadonlyRecord } from "effect/Record";
import {
  type AppHostRead,
  type AppInboxItems,
  type AppInboxStarts,
  type AppManagerChat,
  type AppManagerChatThread,
  type AppMessageSends,
  type AppPoolThreads,
  type AppQueuedMessageSend,
  type AppRefusedMessageSend,
  type AppState,
  type AppStateDelivery,
  type AppStateRead,
  type AppStateSnapshot,
  type AppTranscript,
  NO_INBOX_STARTS,
  NO_MESSAGE_SENDS,
  OWN_TRANSCRIPT,
  sharesUsageData,
  type TaskListPagesHeard,
  withAppStateDelivery,
} from "./app-state.js";
import { HELD_STANDING, type HeldStanding, heldRead } from "./held-read.js";
import type { PlacedInboxRow } from "./inbox-collections.js";
import { chatOfRows, sendingOfRows, threadReadOf } from "./message-chat.js";
import type { PooledMessage } from "./messages-pool.js";
import {
  POOL_INDEX,
  POOL_KIND,
  type PoolKind,
  type PoolKindRows,
  type PoolRow,
  UNSEQUENCED,
} from "./pool-rows.js";
import { threadMissesReplies, threadViewOf } from "./thread-view.js";

function adoptAppStateDelivery(
  held: AppStateSnapshot,
  delivery: AppStateDelivery,
): AppStateSnapshot {
  return delivery.version < held.version ? held : withAppStateDelivery(held, delivery);
}

export function accountKeyOf({ account }: Pick<AppState, "account">): string | undefined {
  return account.status === ACCOUNT_STATUS.SIGNED_IN ? (account.id ?? account.email) : undefined;
}

export interface AppStateBridgeReads {
  readonly requestAppState: () => Promise<AppStateRead>;
  readonly onAppState: (listener: (delivery: AppStateDelivery) => void) => () => void;
}

export interface FollowedAppState {
  readonly written: Promise<void>;
  readonly held: () => AppStateSnapshot | undefined;
  readonly stop: () => void;
}

export interface AppStateBeside {
  readonly heard: (delivery: AppStateDelivery) => void;
  readonly read: (
    read: AppStateSnapshot,
    taskList: TaskListParts,
    pages: TaskListPagesHeard,
  ) => void;
}

export function followAppStateOver(
  bridge: AppStateBridgeReads,
  write: (state: AppStateSnapshot, delivery?: AppStateDelivery) => Promise<void> | undefined,
  report: (message: string, cause: unknown) => void,
  beside?: AppStateBeside,
): FollowedAppState {
  let following = true;
  let held: AppStateSnapshot | undefined;
  let early: AppStateDelivery[] = [];
  let reading = false;

  const readWhole = (): Promise<void> => {
    reading = true;

    return bridge.requestAppState().then(
      ({ taskList, taskListMore, taskListAnswered, ...read }) => {
        reading = false;

        if (!following) return undefined;

        const pages = { more: taskListMore === true, answered: taskListAnswered ?? 0 };

        if (taskList !== undefined) beside?.read(read, taskList, pages);
        held = early.reduce(adoptAppStateDelivery, read);
        early = [];

        return write(held);
      },
      (cause: unknown) => {
        reading = false;
        throw cause;
      },
    );
  };

  const stopHearing = bridge.onAppState((delivered) => {
    beside?.heard(delivered);

    if (held === undefined) {
      early.push(delivered);

      if (!reading) {
        readWhole().catch((cause: unknown) => {
          report("The window's state could not be read; the next delivery asks again.", cause);
        });
      }

      return;
    }

    const next = adoptAppStateDelivery(held, delivered);

    if (next === held) return;
    held = next;
    write(next, delivered);
  });

  const written = readWhole();

  return {
    written,
    held: () => held,
    stop: () => {
      following = false;
      stopHearing();
    },
  };
}

export const selectRun = (state: AppStateSnapshot) => state.run;
export const selectAccount = (state: AppStateSnapshot) => state.account;

export interface SignedInAccount {
  readonly id: string | undefined;
  readonly email: string;
}

export const selectSignedIn = (state: AppStateSnapshot | undefined): SignedInAccount | undefined =>
  state?.account.status === ACCOUNT_STATUS.SIGNED_IN
    ? { id: state.account.id, email: state.account.email }
    : undefined;

export function sameAccount(
  one: SignedInAccount | undefined,
  other: SignedInAccount | undefined,
): boolean {
  if (one === undefined || other === undefined) return one === other;

  return one.id !== undefined && other.id !== undefined
    ? one.id === other.id
    : one.email === other.email;
}

export const selectAudio = (state: AppStateSnapshot) => state.audio;

export type TasksStanding = Omit<
  TasksView,
  "coldReads" | "github" | "live" | "pendingTasks" | "taskSections" | "workspacesStatus"
>;

export const selectTasksStanding = (state: AppStateSnapshot): TasksStanding => {
  const {
    coldReads: _cold,
    github: _github,
    live: _live,
    pendingTasks: _pending,
    taskSections: _sections,
    workspacesStatus: _workspaces,
    ...standing
  } = state.tasks;

  return standing;
};

function inboxReadOf(state: AppStateSnapshot): ProductReadState {
  const read = state[LIVE_READ.INBOX_ITEMS];

  if (read.failed === true) return PRODUCT_READ_STATE.FAILED;

  if (read.rows === undefined) return PRODUCT_READ_STATE.OUT;

  return read.kept === true ? PRODUCT_READ_STATE.KEPT : PRODUCT_READ_STATE.ANSWERED;
}

function tasksReadOf(state: AppStateSnapshot): ProductReadState {
  const { listStatus, listed } = state.tasks;

  if (listStatus === TASKS_READ.FAILED) return PRODUCT_READ_STATE.FAILED;

  if (listStatus === TASKS_READ.READY) return PRODUCT_READ_STATE.ANSWERED;

  return listed === true ? PRODUCT_READ_STATE.KEPT : PRODUCT_READ_STATE.OUT;
}

function workspacesReadOf(state: AppStateSnapshot): ProductReadState {
  const { workspacesStatus, workspaces } = state.tasks;

  if (workspacesStatus === TASKS_READ.FAILED) return PRODUCT_READ_STATE.FAILED;

  if (workspacesStatus === TASKS_READ.READY) return PRODUCT_READ_STATE.ANSWERED;

  return workspaces.length > 0 ? PRODUCT_READ_STATE.KEPT : PRODUCT_READ_STATE.OUT;
}

export function launchReadStates(state: AppStateSnapshot) {
  return {
    inbox_read: inboxReadOf(state),
    tasks_read: tasksReadOf(state),
    workspaces_read: workspacesReadOf(state),
  };
}

export const selectPendingTasks = (state: AppStateSnapshot) => state.tasks.pendingTasks;

export const selectUnseenAgents = (state: AppStateSnapshot) => state.agents.unseen;

export function selectUnseenAmong(
  agentIds: ReadonlySet<string>,
): (state: AppStateSnapshot) => readonly string[] {
  return (state) => state.agents.unseen.filter((agentId) => agentIds.has(agentId));
}

export const selectInbox = (state: AppStateSnapshot) => state.inbox;
export const selectInboxWaiting = (state: AppStateSnapshot) => state.inbox.waiting;
export const selectInboxTasks = (state: AppStateSnapshot) => state.inbox.tasks;

export const selectInboxStarts = (state: AppStateSnapshot): AppInboxStarts =>
  state.inboxStarts ?? NO_INBOX_STARTS;

const NO_REFUSED_MESSAGE_SENDS: readonly AppRefusedMessageSend[] = [];

export const selectMessageSends = (state: AppStateSnapshot): AppMessageSends =>
  state.messageSends ?? NO_MESSAGE_SENDS;

export const selectQueuedMessageSends = (
  state: AppStateSnapshot,
): readonly AppQueuedMessageSend[] => selectMessageSends(state).queued;

export const selectRefusedMessageSends = (
  state: AppStateSnapshot,
): readonly AppRefusedMessageSend[] =>
  selectMessageSends(state).refused ?? NO_REFUSED_MESSAGE_SENDS;

export const selectMachineCommands = (state: AppStateSnapshot) => state.machineCommands;

export const selectMachineCommandDevice = (state: AppStateSnapshot) =>
  state.machineCommands.deviceId;

export const selectNotifications = (state: AppStateSnapshot) => state.notifications;
export const selectNetwork = (state: AppStateSnapshot) => state.network;
export const selectSessionReplay = (state: AppStateSnapshot) => state.sessionReplay;
export const selectPortForwarding = (state: AppStateSnapshot) => state.portForwarding;
export const selectMirrors = (state: AppStateSnapshot) => state.mirrors;
export const selectVoiceCall = (state: AppStateSnapshot) => state.voiceCall;
export const selectPermissionCoach = (state: AppStateSnapshot) => state.permissionCoach;

type RowsRead<Kind extends PoolKind> = AppHostRead<readonly PoolKindRows[Kind][]>;

const selectListedThreads = (accountId: string) => (state: AppState) =>
  // SAFETY: the pool lays a thread key's rows from that kind alone (`heldPoolRows`).
  state[LIVE_READ.POOL_ROWS][POOL_KIND.MANAGER_THREAD]?.[POOL_INDEX.WHOLE]?.[accountId] as
    | RowsRead<typeof POOL_KIND.MANAGER_THREAD>
    | undefined;

type ThreadsRead = AppHostRead<ManagerThreadsPageView>;

function threadsReadOf(
  read: RowsRead<typeof POOL_KIND.MANAGER_THREAD> | undefined,
): ThreadsRead | undefined {
  const { rows, ...standing } = read ?? {};

  if (rows !== undefined)
    return { ...standing, rows: { threads: rows.map((row) => threadViewOf(row)) } };

  return read === undefined ? undefined : standing;
}

export const selectReaderThreads = keyedSelect((accountId: string) =>
  memoizedSelect((state: AppState) => [selectListedThreads(accountId)(state)], threadsReadOf),
);

export const LIVE_MARK = {
  MAC_OFFLINE: "mac-offline",
  SERVICE_OFFLINE: "service-offline",
  CATCHING_UP: "catching-up",
} as const;

export type LiveMark = (typeof LIVE_MARK)[keyof typeof LIVE_MARK];

export const LIVE_MARK_WORDS = {
  [LIVE_MARK.MAC_OFFLINE]: { word: "Offline", hint: "You're offline." },
  [LIVE_MARK.SERVICE_OFFLINE]: {
    word: "Offline",
    hint: "Can't connect. Check your internet connection.",
  },
  [LIVE_MARK.CATCHING_UP]: {
    word: "Catching up",
    hint: "Live updates fell behind. What you see may be out of date.",
  },
} as const satisfies Record<LiveMark, { readonly word: string; readonly hint: string }>;

export const selectLiveMark = (state: AppStateSnapshot): LiveMark | undefined => {
  const { network } = state;

  if (!network.online) return LIVE_MARK.MAC_OFFLINE;

  if (!network.reachable) return LIVE_MARK.SERVICE_OFFLINE;

  if (state.tasks.live === HOST_LIVE.CATCHING_UP) return LIVE_MARK.CATCHING_UP;

  return undefined;
};

export const selectTaskListStatus = (state: AppStateSnapshot) => state.tasks.listStatus;

export const selectTaskListListed = (state: AppStateSnapshot): boolean =>
  state.tasks.listed === true;

export const selectWorkspaces = (state: AppStateSnapshot) => state.tasks.workspaces;

export const selectAppSettingsView = (state: AppStateSnapshot): AppSettingsView | undefined =>
  state.settings === undefined ? undefined : appSettingsView(state.settings);

export const selectPullRequestsOnGitHub = (state: AppStateSnapshot): boolean =>
  selectSignedIn(state) !== undefined &&
  selectAppSettingsView(state)?.pullRequestOpen === PULL_REQUEST_OPEN.GITHUB;

export const selectSharesUsageData = (state: AppStateSnapshot): boolean | undefined =>
  sharesUsageData(state);

export const selectDeveloperMode = (state: AppStateSnapshot): boolean =>
  state.settings?.stored.developerMode === true;

export const selectWorkspaceOrder = (state: AppStateSnapshot): string | undefined =>
  state.settings?.stored.workspaceOrder;

export const selectAdminAccess = (state: AppStateSnapshot): boolean => state.access.admin === true;

export const selectAdminAccessPending = (state: AppStateSnapshot): boolean =>
  state.access.pending === true;

export interface SupportAccessStanding {
  readonly granted: boolean;
  readonly grantable: boolean;
  readonly words: string | undefined;
}

export const selectSupportAccessInputs = (
  state: AppStateSnapshot,
): Pick<AppStateSnapshot, "access" | "account"> => ({
  access: state.access,
  account: state.account,
});

export function supportAccessStanding(
  state: Pick<AppStateSnapshot, "access" | "account">,
  now: number,
): SupportAccessStanding {
  const until = state.access.supportAccessUntil;
  const granted = until !== undefined && until > now;

  const impersonated =
    state.account.status === ACCOUNT_STATUS.SIGNED_IN && state.account.impersonated === true;

  return {
    granted,
    grantable: !granted && !impersonated && state.access.pending !== true,
    words: granted
      ? `The ${PRODUCT_NAME} team can sign in as you until ${formatInstant(until)}.`
      : undefined,
  };
}

function keyedSelect<Key, State, Slice>(
  selectOf: (key: Key) => (state: State) => Slice,
): (key: Key) => (state: State) => Slice {
  const selects = new Map<Key, (state: State) => Slice>();

  return (key) => {
    const held = selects.get(key) ?? selectOf(key);
    selects.set(key, held);

    return held;
  };
}

export const selectSyncApplied = keyedSelect(
  (family: SyncSwitch) => (state: AppState) => state.syncApplied.includes(family),
);

export function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

export const selectCapability = keyedSelect(
  (capability: HostCapability) => (state: AppStateSnapshot) =>
    state.run.capabilities.includes(capability),
);

export function memoizedSelect<
  Inputs extends unknown[],
  A,
  State extends AppState = AppStateSnapshot,
>(inputs: (state: State) => [...Inputs], derive: (...inputs: Inputs) => A): (state: State) => A {
  let held: { readonly inputs: Inputs; readonly answer: A } | undefined;

  return (state) => {
    const next = inputs(state);

    if (held !== undefined && next.every((input, at) => input === held?.inputs[at])) {
      return held.answer;
    }

    held = { inputs: next, answer: derive(...next) };

    return held.answer;
  };
}

const SHARE_DEPTH = 500;

function itemId<T>(item: T): string | undefined {
  if (!isPlainObject(item)) return undefined;
  const id = item.id;

  return Predicate.isString(id) ? id : undefined;
}

function heldById<T>(held: readonly T[]): ReadonlyMap<string, T> {
  const byId = new Map<string, T>();

  for (const item of held) {
    const id = itemId(item);

    if (id !== undefined && !byId.has(id)) byId.set(id, item);
  }

  return byId;
}

function isObject<T>(value: T): value is T & object {
  return Predicate.isObjectOrArray(value);
}

function isPlainObject<T>(value: T): value is T & ReadonlyRecord<string, unknown> {
  if (!isObject(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

function sharedItem<Held, Next>(held: Held, next: Next, depth: number): Held | Next {
  return isObject(held) && isObject(next) ? shareAppState<Held | Next>(held, next, depth) : next;
}

function sharedList(
  held: readonly unknown[],
  next: readonly unknown[],
  depth: number,
): readonly unknown[] {
  let partners: ReadonlyMap<string, unknown> | undefined;
  let members: ReadonlySet<unknown> | undefined;
  let parts: unknown[] | undefined;
  let keptNext = true;

  for (let at = 0; at < next.length; at++) {
    const nextItem = next[at];
    const placed = held[at];
    let shared = nextItem;

    if (placed !== nextItem && isObject(nextItem)) {
      const id = itemId(nextItem);

      if (id !== undefined) {
        const moved = itemId(placed) !== id;

        if (moved) partners ??= heldById(held);
        shared = sharedItem(moved ? partners?.get(id) : placed, nextItem, depth);
      } else if (members?.has(nextItem) !== true) {
        shared = sharedItem(placed, nextItem, depth);

        if (members === undefined && shared !== placed) {
          members = new Set(held);

          if (members.has(nextItem)) shared = nextItem;
        }
      }
    }

    if (shared !== nextItem) keptNext = false;

    if (at >= held.length || shared !== placed) parts ??= held.slice(0, at);
    parts?.push(shared);
  }

  if (parts === undefined && next.length === held.length) return held;

  if (keptNext) return next;

  return parts ?? held.slice(0, next.length);
}

type Fields = ReadonlyRecord<string, unknown>;

function fieldsReused(held: Fields, next: Fields, until?: string): [string, unknown][] {
  const reused: [string, unknown][] = [];

  for (const key in next) {
    if (key === until) break;

    if (Object.hasOwn(next, key) && held[key] !== next[key]) reused.push([key, held[key]]);
  }

  return reused;
}

function sharedRecord(held: Fields, next: Fields, depth: number): Fields {
  let fields: [string, unknown][] | undefined;
  let unmatched = 0;
  let unchanged = true;
  let reused = false;

  for (const key in held) if (Object.hasOwn(held, key)) unmatched += 1;

  for (const key in next) {
    if (!Object.hasOwn(next, key)) continue;
    const nextItem = next[key];
    const placed = held[key];
    const stood = Object.hasOwn(held, key);
    const shared = placed === nextItem ? nextItem : sharedItem(placed, nextItem, depth);

    if (stood) unmatched -= 1;

    if (unchanged && !(stood && shared === placed)) {
      unchanged = false;

      if (reused) fields = fieldsReused(held, next, key);
    }

    if (shared === nextItem) continue;
    reused = true;

    if (unchanged) continue;
    fields ??= [];
    fields.push([key, shared]);
  }

  if (unchanged && unmatched === 0) return held;

  if (!reused) return next;

  return { ...next, ...Object.fromEntries(fields ?? fieldsReused(held, next)) };
}

export function shareAppState<T>(held: T, next: T, depth = 0): T {
  if (held === next || depth > SHARE_DEPTH) return next;

  if (Arr.isArray(held) && Arr.isArray(next)) {
    // SAFETY: the list answered is `held`, `next`, or one equal to `next` built of their items.
    return sharedList(held, next, depth + 1) as T;
  }

  if (!isPlainObject(held) || !isPlainObject(next) || itemId(held) !== itemId(next)) return next;

  // SAFETY: the record answered is `held`, `next`, or one equal to `next` built of their fields.
  return sharedRecord(held, next, depth + 1) as T;
}

export function answerKeeper<T>(): (next: T) => T {
  let held: { readonly answer: T } | undefined;

  return (next) => {
    const answer = held === undefined ? next : shareAppState(held.answer, next);
    held = { answer };

    return answer;
  };
}

const NO_INBOX_READS: InboxItemReads = new Map();

function feedReads(feed: AppStateSnapshot[typeof LIVE_READ.INBOX_ITEMS]): InboxItemReads {
  const rows = feed.rows;

  return rows === undefined ? NO_INBOX_READS : new Map(Object.entries(rows[INBOX_SCOPE_KIND.TASK]));
}

export interface InboxHoldings<Item extends InboxFields = InboxItem> {
  readonly read: ReadonlyMap<string, readonly Item[]>;
  readonly tasks: readonly { readonly taskId: string }[];
  readonly keptHolders: readonly TaskSummary[];
  readonly agents: Readonly<Record<string, readonly Item[]>>;
  readonly stored?: true;
}

const NO_AGENT_ITEMS: Readonly<Record<string, readonly InboxItem[]>> = {};

const NO_KEPT_HOLDERS: readonly TaskSummary[] = [];

function taskListPending(listStatus: AppStateSnapshot["tasks"]["listStatus"]): boolean {
  return listStatus === TASKS_READ.IDLE || listStatus === TASKS_READ.READING;
}

function tasksOfFeed(read: InboxItemReads): readonly { readonly taskId: string }[] {
  return [...read]
    .flatMap(([taskId, items]) =>
      items.length === 0
        ? []
        : [{ taskId, updatedAt: Math.max(...items.map((item) => item.updatedAt)) }],
    )
    .sort((one, other) => other.updatedAt - one.updatedAt);
}

export const selectInboxHoldings = memoizedSelect(
  (state: AppState) => [state[LIVE_READ.INBOX_ITEMS], state.inbox.tasks, state.tasks.listStatus],
  (feed, tasks, listStatus): InboxHoldings => {
    const read = feedReads(feed);

    return {
      read,
      tasks: feed.kept === true && tasks.length === 0 ? tasksOfFeed(read) : tasks,
      keptHolders: taskListPending(listStatus)
        ? (feed.keptHolders ?? NO_KEPT_HOLDERS)
        : NO_KEPT_HOLDERS,
      agents: feed.rows?.agents ?? NO_AGENT_ITEMS,
      ...(feed.stored === true ? { stored: true } : undefined),
    };
  },
);

function attentionByHolder(pooled: readonly PoolRow[]): ReadonlyMap<string, readonly InboxRow[]> {
  const byHolder = new Map<string, InboxRow[]>();

  for (const each of pooled) {
    // SAFETY: the pool lays an inboxThread key's rows from that kind alone (`heldPoolRows`).
    const { taskId, ...row } = each as PlacedInboxRow;
    const holder = taskId ?? row.agentId;
    const rows = byHolder.get(holder) ?? [];
    rows.push(row);
    byHolder.set(holder, rows);
  }

  return byHolder;
}

type AttentionGroups = ReadonlyMap<string, readonly InboxRow[]>;

const NO_ATTENTION: AttentionGroups = new Map();

function attentionReadOf(state: AppState, readerId: string | undefined) {
  return readerId === undefined
    ? undefined
    : state[LIVE_READ.POOL_ROWS][POOL_KIND.INBOX_THREAD]?.[POOL_INDEX.ATTENTION]?.[readerId];
}

export function inboxAttentionSelect(): (state: AppState) => AttentionGroups | undefined {
  let counted: { readonly readerId: string; readonly groups: AttentionGroups } | undefined;

  return memoizedSelect(
    (state: AppState) => {
      const readerId = selectInboxReader(state);

      return [
        readerId,
        state[LIVE_READ.INBOX_ITEMS].stored === true,
        attentionReadOf(state, readerId),
      ];
    },
    (readerId, stored, read): AttentionGroups | undefined => {
      if (readerId === undefined || !stored) {
        counted = undefined;

        return undefined;
      }

      if (counted?.readerId !== readerId || read === undefined) counted = undefined;

      if (read?.rows === undefined) return counted?.groups ?? NO_ATTENTION;
      counted = { readerId, groups: attentionByHolder(read.rows) };

      return counted.groups;
    },
  );
}

const NO_OLDER: AppInboxItems = { [INBOX_SCOPE_KIND.TASK]: {} };

export function selectInboxOlder(state: AppStateSnapshot): AppInboxItems {
  return state[LIVE_READ.INBOX_OLDER].rows ?? NO_OLDER;
}

function selectInboxFound(
  state: AppStateSnapshot,
  place: InboxSearchPlace,
): AppInboxItems | undefined {
  return state[LIVE_READ.INBOX_FOUND][place]?.rows?.items;
}

const besideHeld = new WeakMap<AppInboxItems, WeakMap<AppInboxItems, AppInboxItems>>();

function inboxBeyondFeed(
  older: AppInboxItems | undefined,
  found: AppInboxItems | undefined,
): AppInboxItems | undefined {
  if (older === undefined || found === undefined) return older ?? found;
  const held = besideHeld.get(older)?.get(found);

  if (held !== undefined) return held;
  const beside = inboxWithOlder(older, found);

  const byFound = besideHeld.get(older) ?? new WeakMap<AppInboxItems, AppInboxItems>();
  byFound.set(found, beside);
  besideHeld.set(older, byFound);

  return beside;
}

export function selectInboxBeyondFeed(
  state: AppStateSnapshot,
  shown: { readonly older: boolean; readonly place: InboxSearchPlace },
): AppInboxItems | undefined {
  return inboxBeyondFeed(
    shown.older ? state[LIVE_READ.INBOX_OLDER].rows : undefined,
    selectInboxFound(state, shown.place),
  );
}

export function selectInboxHeldBeyondFeed(state: AppStateSnapshot): AppInboxItems | undefined {
  return Object.values(INBOX_SEARCH_PLACE).reduce(
    (held, place) => inboxBeyondFeed(held, selectInboxFound(state, place)),
    state[LIVE_READ.INBOX_OLDER].rows,
  );
}

export type InboxItemsOf<Item> = {
  readonly [INBOX_SCOPE_KIND.TASK]: Readonly<Record<string, readonly Item[]>>;
  readonly agents?: Readonly<Record<string, readonly Item[]>>;
};

type OrderedItem = Pick<InboxItem, "id" | "status" | "updatedAt">;

export function inboxItemsIn(items: AppInboxItems | undefined): readonly InboxItem[] {
  if (items === undefined) return [];

  return [
    ...Object.values(items[INBOX_SCOPE_KIND.TASK]),
    ...Object.values(items.agents ?? {}),
  ].flat();
}

function findInboxItem(
  items: AppInboxItems | undefined,
  isIt: (item: InboxItem) => boolean,
): InboxItem | undefined {
  if (items === undefined) return undefined;

  for (const list of [
    ...Object.values(items[INBOX_SCOPE_KIND.TASK]),
    ...Object.values(items.agents ?? {}),
  ]) {
    const found = list.find(isIt);

    if (found !== undefined) return found;
  }

  return undefined;
}

export interface InboxItemPlace {
  readonly itemId: string;
  readonly agentId?: string | undefined;
  readonly taskId: string | null;
}

export function inboxItemAt(
  items: AppInboxItems | undefined,
  { itemId, agentId, taskId }: InboxItemPlace,
): InboxItem | undefined {
  const onAgent = agentId === undefined ? undefined : items?.agents?.[agentId];
  const list = taskId === null ? onAgent : items?.[INBOX_SCOPE_KIND.TASK][taskId];
  const isIt = (item: InboxItem) => item.id === itemId;

  return list?.find(isIt) ?? findInboxItem(items, isIt);
}

export function openThreadAskIn(
  items: AppInboxItems | undefined,
  agentId: string,
  thread: string,
): InboxItem | undefined {
  return findInboxItem(
    items,
    (item) =>
      item.agentId === agentId && item.chatThread === thread && item.status === INBOX_STATUS.OPEN,
  );
}

const olderById = new WeakMap<AppInboxItems, ReadonlyMap<string, InboxItem>>();

export function inboxOlderItem(
  older: AppInboxItems | undefined,
  id: string,
): InboxItem | undefined {
  if (older === undefined) return undefined;
  let byId = olderById.get(older);

  if (byId === undefined) {
    byId = new Map(inboxItemsIn(older).map((item) => [item.id, item] as const));
    olderById.set(older, byId);
  }

  return byId.get(id);
}

function holdsNone<Item>(older: InboxItemsOf<Item>): boolean {
  return (
    Object.keys(older[INBOX_SCOPE_KIND.TASK]).length === 0 &&
    Object.keys(older.agents ?? {}).length === 0
  );
}

function idsIn(lists: Iterable<readonly OrderedItem[]>): ReadonlySet<string> {
  const ids = new Set<string>();

  for (const items of lists) for (const item of items) ids.add(item.id);

  return ids;
}

function listsWithOlder<Item extends OrderedItem>(
  live: ReadonlyMap<string, readonly Item[]>,
  older: Readonly<Record<string, readonly Item[]>> | undefined,
  liveIds: ReadonlySet<string>,
): Map<string, readonly Item[]> {
  const lists = new Map(live);

  for (const [holder, items] of Object.entries(older ?? {})) {
    const past = items.filter((item) => !liveIds.has(item.id));

    if (past.length === 0) continue;
    const own = live.get(holder);
    lists.set(holder, own === undefined ? past : inboxInOrder([...own, ...past]));
  }

  return lists;
}

export function inboxWithOlder(live: AppInboxItems, older: AppInboxItems): AppInboxItems {
  if (holdsNone(older)) return live;
  const onTasks = live[INBOX_SCOPE_KIND.TASK];
  const onAgents = live.agents ?? {};
  const liveIds = idsIn([...Object.values(onTasks), ...Object.values(onAgents)]);

  const plans = listsWithOlder(
    new Map(Object.entries(onTasks)),
    older[INBOX_SCOPE_KIND.TASK],
    liveIds,
  );

  const agents = listsWithOlder(new Map(Object.entries(onAgents)), older.agents, liveIds);

  return agents.size === 0
    ? { [INBOX_SCOPE_KIND.TASK]: Object.fromEntries(plans) }
    : { [INBOX_SCOPE_KIND.TASK]: Object.fromEntries(plans), agents: Object.fromEntries(agents) };
}

export function inboxHoldingsWithOlder<Item extends InboxFields & OrderedItem = InboxItem>(
  live: InboxHoldings<Item>,
  older: InboxItemsOf<Item>,
): InboxHoldings<Item> {
  if (holdsNone(older)) return live;
  const liveIds = idsIn([...live.read.values(), ...Object.values(live.agents)]);
  const read = listsWithOlder(live.read, older[INBOX_SCOPE_KIND.TASK], liveIds);
  const agents = listsWithOlder(new Map(Object.entries(live.agents)), older.agents, liveIds);
  const named = new Set(live.tasks.map(({ taskId }) => taskId));

  const added = Object.keys(older[INBOX_SCOPE_KIND.TASK])
    .flatMap((taskId) => {
      const items = read.get(taskId) ?? [];

      return named.has(taskId) || items.length === 0
        ? []
        : [{ taskId, updatedAt: Math.max(...items.map((item) => item.updatedAt)) }];
    })
    .sort((one, other) => other.updatedAt - one.updatedAt)
    .map(({ taskId }) => ({ taskId }));

  return {
    ...live,
    read,
    tasks: added.length === 0 ? live.tasks : [...live.tasks, ...added],
    agents: Object.fromEntries(agents),
  };
}

const namedAgents = new WeakMap<ListedAgent, InboxHolderAgent>();

export function holderAgentOf(agent: ListedAgent): InboxHolderAgent {
  const kept = namedAgents.get(agent);

  if (kept !== undefined) return kept;

  const named: InboxHolderAgent = {
    id: agent.id,
    name: agentName(agent),
    ...(agent.personalName == null ? undefined : { personalName: agent.personalName }),
    model: agent.model,
    workspaceId: agent.workspaceId,
    repository: agent.repository,
    ...(agent.kind === undefined ? undefined : { kind: agent.kind }),
    ...(agent.face === undefined ? undefined : { face: agent.face }),
    ...(agent.isPrivate === true ? { isPrivate: true } : undefined),
    ...(agent.managerRole === undefined ? undefined : { managerRole: agent.managerRole }),
  };

  namedAgents.set(agent, named);

  return named;
}

function agentGroupsIn<Item extends InboxFields>(
  held: InboxHoldings<Item>["agents"],
  listedAgents: readonly ListedAgent[],
  workspaceId: string | undefined,
): readonly InboxGroup<InboxAgentHolder, Item>[] {
  const byId = new Map(listedAgents.map((agent) => [agent.id, agent]));

  return Object.entries(held).flatMap(([agentId, items]) => {
    const agent = byId.get(agentId);

    if (agent === undefined || items.length === 0) return [];

    if (workspaceId !== undefined && agent.workspaceId !== workspaceId) return [];

    return [inboxGroup(agentHolder(holderAgentOf(agent)), items)];
  });
}

export function inboxGroupsIn<Item extends InboxFields = InboxItem>(
  holdings: InboxHoldings<Item>,
  listed: readonly TaskSummary[],
  workspaceId: string | undefined,
  listedAgents: readonly ListedAgent[],
): readonly InboxGroup<InboxAnyHolder, Item>[] {
  const held = new Set(listed.map((task) => task.id));
  const kept = holdings.keptHolders.filter((task) => !held.has(task.id));
  const tasks = kept.length === 0 ? listed : [...listed, ...kept];

  const onTasks = inboxGroups(holdings.read, {
    tasks: holdings.tasks,
    listed:
      workspaceId === undefined ? tasks : tasks.filter((task) => task.workspaceId === workspaceId),
  });

  const onAgents = agentGroupsIn(holdings.agents, listedAgents, workspaceId);

  return onAgents.length === 0 ? onTasks : [...onTasks, ...onAgents];
}

export function selectInboxReader(state: AppState): string | undefined {
  return state.account.status === ACCOUNT_STATUS.SIGNED_IN ? state.account.id : undefined;
}

export const INBOX_FEED = {
  READING: "reading",
  FAILED: "failed",
  ANSWERED: "answered",
} as const;

export type InboxFeed = (typeof INBOX_FEED)[keyof typeof INBOX_FEED];

export function selectInboxFeed(state: AppStateSnapshot): InboxFeed {
  const feed = state[LIVE_READ.INBOX_ITEMS];

  if (feed.rows !== undefined) {
    return taskListPending(state.tasks.listStatus) && !keptHoldersHoldAll(feed)
      ? INBOX_FEED.READING
      : INBOX_FEED.ANSWERED;
  }

  return feed.failed === true ? INBOX_FEED.FAILED : INBOX_FEED.READING;
}

export function selectInboxStanding(state: AppStateSnapshot): HeldStanding {
  const feed = state[LIVE_READ.INBOX_ITEMS];
  const { standing } = heldRead(feed);

  return standing === HELD_STANDING.LIVE &&
    taskListPending(state.tasks.listStatus) &&
    !keptHoldersHoldAll(feed)
    ? HELD_STANDING.NEVER
    : standing;
}

function keptHoldersHoldAll(feed: AppStateSnapshot[typeof LIVE_READ.INBOX_ITEMS]): boolean {
  const kept = new Set((feed.keptHolders ?? NO_KEPT_HOLDERS).map((task) => task.id));
  const rows = feed.rows?.[INBOX_SCOPE_KIND.TASK] ?? {};

  return (
    kept.size > 0 &&
    Object.entries(rows).every(([taskId, items]) => items.length === 0 || kept.has(taskId))
  );
}

export function inboxFeedHolds(state: AppStateSnapshot, itemId: string | undefined): boolean {
  const rows = state[LIVE_READ.INBOX_ITEMS].rows;

  if (rows === undefined || itemId === undefined) return false;

  return [...Object.values(rows[INBOX_SCOPE_KIND.TASK]), ...Object.values(rows.agents ?? {})].some(
    (items) => items.some((item) => item.id === itemId),
  );
}

export type FollowedAgent = ListedAgent;

export function selectTranscript(
  transcript: AgentTranscriptKey,
): (state: AppStateSnapshot) => AppHostRead<AppTranscript> | undefined {
  return (state) =>
    state[LIVE_READ.TRANSCRIPT][transcript.agentId]?.[transcript.callId ?? OWN_TRANSCRIPT];
}

export function selectRefusedAgents(state: AppStateSnapshot): readonly string[] {
  return Object.entries(state[LIVE_READ.TRANSCRIPT]).flatMap(([agentId, held]) =>
    held[OWN_TRANSCRIPT]?.rows?.sending?.some((message) => message.refused !== undefined) === true
      ? [agentId]
      : [],
  );
}

export function selectPoolThread(
  agentId: string,
  root: string,
): (state: AppStateSnapshot) => AppHostRead<readonly PoolRow[]> | undefined {
  return (state) => state[LIVE_READ.POOL_THREAD][agentId]?.[root];
}

export interface MessageSliceOf {
  readonly agentId: string;
  readonly root?: string | undefined;
}

interface MessageSliceRows {
  readonly items: readonly PooledMessage[];
  readonly asks: readonly PooledMessage[];
  readonly hasOlder: boolean;
  readonly before?: number;
}

export interface MessageSlice extends MessageSliceRows {
  readonly backfilling: boolean;
  readonly synced: boolean;
  readonly failed: boolean;
}

const NO_SLICE_ROWS: MessageSliceRows = { items: [], asks: [], hasOlder: false };

function messageSliceRows(
  { agentId, root }: MessageSliceOf,
  limit: number,
  rows: readonly PooledMessage[] | undefined,
): MessageSliceRows {
  if (rows === undefined) return NO_SLICE_ROWS;
  const own = rows.filter((row) => row.agentId === agentId);
  const said = own.filter((row) => row.chatId !== root);
  const rootRow = root === undefined ? undefined : own.find((row) => row.chatId === root);
  const shown = said.slice(0, limit);
  const oldest = shown.at(-1);

  const more =
    root === undefined
      ? said.filter((row) => row.seq !== UNSEQUENCED).length > MESSAGES_PAGE
      : threadMissesReplies(own, root);

  const hasOlder = said.length > limit || more;

  return {
    items: rootRow === undefined ? shown : [...shown, rootRow],
    asks: rows.filter((row) => row.agentId !== agentId),
    hasOlder,
    ...(hasOlder && oldest !== undefined && oldest.seq !== UNSEQUENCED
      ? { before: oldest.seq }
      : undefined),
  };
}

export function selectMessageSlice(
  of: MessageSliceOf,
  limit: number = MESSAGES_PAGE,
): (state: AppState) => MessageSlice {
  const { agentId, root } = of;

  const read = (state: AppState) =>
    root === undefined
      ? state[LIVE_READ.POOL_ROWS][POOL_KIND.MESSAGE]?.[POOL_INDEX.CHAT]?.[agentId]
      : state[LIVE_READ.POOL_THREAD][agentId]?.[root];

  const rowsOf = memoizedSelect(
    // SAFETY: the host lays message rows at a chat's place in the pool's slice (`heldPoolRows`) and at a thread's place in the threads' slice (`heldPoolThreads`).
    (state: AppState) => [read(state)?.rows as readonly PooledMessage[] | undefined],
    (rows) => messageSliceRows(of, limit, rows),
  );

  return memoizedSelect(
    (state: AppState) => {
      const held = read(state);
      const failed = held?.failed === true;

      return [rowsOf(state), failed, !failed && held?.rows !== undefined && held.kept !== true];
    },
    (rows, failed, synced) => ({ ...rows, backfilling: !synced && !failed, synced, failed }),
  );
}

const EVERY_MESSAGE = Number.POSITIVE_INFINITY;

function messagesRead<Rows>(slice: MessageSlice, rows: Rows): AppHostRead<Rows> | undefined {
  if (slice.synced) return { rows };

  if (slice.items.length === 0) return slice.failed ? { failed: true } : undefined;

  return slice.failed ? { rows, kept: true, failed: true } : { rows, kept: true };
}

const NONE_SENDING: readonly ManagerChatSending[] = [];

function repliesSending(threads: AppPoolThreads[string] | undefined) {
  // SAFETY: the host lays message rows alone at a thread's place in the threads' slice (`heldPoolThreads`).
  const rows = Object.values(threads ?? {}).flatMap(
    (read) => (read.rows ?? []) as readonly PooledMessage[],
  );

  const sending = sendingOfRows(rows);

  return sending.length === 0 ? NONE_SENDING : sending;
}

function withRepliesSending(
  chat: AppManagerChat,
  replies: readonly ManagerChatSending[],
): AppManagerChat {
  const own = chat.sending ?? NONE_SENDING;
  const held = new Set(own.map(({ clientKey }) => clientKey));
  const more = replies.filter(({ clientKey }) => !held.has(clientKey));

  return more.length === 0
    ? chat
    : { ...chat, sending: [...own, ...more].toSorted((one, other) => one.sentAt - other.sentAt) };
}

export function selectHeldChat(
  agentId: string,
): (state: AppState) => AppHostRead<AppManagerChat> | undefined {
  const slice = selectMessageSlice({ agentId }, EVERY_MESSAGE);

  const sending = memoizedSelect(
    (state: AppState) => [state[LIVE_READ.POOL_THREAD][agentId]],
    repliesSending,
  );

  const chat = memoizedSelect(
    (state: AppState) => {
      const { items, asks, hasOlder, backfilling } = slice(state);
      const paintedPage = backfilling && items.length >= MESSAGES_PAGE;

      return [items, asks, hasOlder || paintedPage, sending(state)];
    },
    (items, asks, more, replies) =>
      withRepliesSending(chatOfRows([...items, ...asks], more), replies),
  );

  return memoizedSelect((state: AppState) => [slice(state), chat(state)], messagesRead);
}

export function selectHeldChatThread(
  agentId: string,
  root: string,
): (state: AppState) => AppHostRead<AppManagerChatThread> | undefined {
  const slice = selectMessageSlice({ agentId, root }, EVERY_MESSAGE);

  const thread = memoizedSelect(
    (state: AppState) => {
      const { items, asks, hasOlder } = slice(state);

      return [items, asks, hasOlder];
    },
    (items, asks, hasOlder) => threadReadOf(chatOfRows([...items, ...asks], hasOlder), root),
  );

  return memoizedSelect((state: AppState) => [slice(state), thread(state)], messagesRead);
}

export function selectThreadRoot(
  agentId: string,
  message: string,
): (state: AppStateSnapshot) => string | undefined {
  const thread = selectHeldChatThread(agentId, message);

  return (state) => thread(state)?.rows?.root?.threadRoot ?? undefined;
}

export function heldChatThreads(
  state: AppStateSnapshot,
  agentId: string,
): readonly AppHostRead<AppManagerChatThread>[] {
  return Object.keys(state[LIVE_READ.POOL_THREAD][agentId] ?? {}).flatMap(
    (root) => selectHeldChatThread(agentId, root)(state) ?? [],
  );
}

export const selectModels = keyedSelect(
  (workspaceId: string | undefined) =>
    (state: AppStateSnapshot): AppHostRead<ModelsAnswer> | undefined => {
      const accountId = signedInAccountId(state.account);

      return accountId === undefined || workspaceId === undefined
        ? undefined
        : state[LIVE_READ.MODELS][accountId]?.[workspaceId];
    },
);

const NO_CHAT_ASKS: ReadonlyMap<string, InboxItem> = new Map();

export function selectManagerChatAsks(
  managerId: string,
): (state: AppStateSnapshot) => ReadonlyMap<string, InboxItem> {
  const chat = selectHeldChat(managerId);

  return memoizedSelect(
    (state: AppStateSnapshot) => [
      chat(state)?.rows?.asks,
      state[LIVE_READ.INBOX_ITEMS].rows?.agents?.[managerId],
    ],
    (carried, fed) => {
      const items = carried ?? fed;

      return items === undefined ? NO_CHAT_ASKS : chatAsksByMessage(items, managerId);
    },
  );
}

export function selectAgentPinned(agentId: string): (state: AppStateSnapshot) => boolean {
  return (state) => (state.tasks.taskAgentPins ?? []).some((pin) => pin.agentId === agentId);
}

export const selectAgentDefault = keyedSelect(
  (workspaceId: string | undefined) =>
    (state: AppStateSnapshot): ModelChoice | undefined => {
      const accountId = signedInAccountId(state.account);

      if (accountId === undefined || workspaceId === undefined) return undefined;
      const preferences = state[LIVE_READ.ACCOUNT_PREFERENCES][accountId]?.[workspaceId];

      if (preferences?.rows === undefined && preferences?.failed !== true) return undefined;

      return agentDefaultOf(
        preferences?.rows?.agent,
        state[LIVE_READ.MODELS][accountId]?.[workspaceId] ?? {},
      );
    },
);
