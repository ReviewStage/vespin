import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import { agentDefaultOf } from "@repo/features/account-preferences-live";
import {
  type AgentTranscriptKey,
  INBOX_SCOPE_KIND,
  type ManagerChatSending,
} from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { GitHubRepositoriesAnswer } from "@repo/features/github-repositories-wire";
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
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import { LIVE_READ } from "@repo/features/live-wire";
import { chatAsksByMessage } from "@repo/features/manager-chat-ask";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { chatMessageOfRow, MESSAGES_PAGE } from "@repo/features/messages-live";
import { agentName } from "@repo/features/model-label";
import type { ModelChoice, ModelsAnswer } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SYNC_FAMILY, type SyncSwitch } from "@repo/features/sync-families";
import type { TaskSummary } from "@repo/features/task-wire";
import type { TaskListParts } from "@repo/features/tasks-view";
import { HOST_LIVE, TASKS_READ } from "@repo/features/tasks-view";
import { formatInstant } from "@repo/features/time-format";
import {
  type AccountExperiment,
  type AccountExperimentChoices,
  accountExperimentChoices,
  type ExperimentChoices,
  experimentOn,
  experimentSwitchOn,
  type HostCapability,
  NO_EXPERIMENTS,
  NO_WORKSPACE_EXPERIMENTS,
  PULL_REQUEST_OPEN,
  type WorkspaceExperiment,
  type WorkspaceExperimentChoices,
  workspaceExperimentChoicesFrom,
} from "@repo/settings";
import { type InboxView, shownInboxViews } from "@repo/settings/inbox-view";
import { type AppSettingsView, appSettingsView } from "@repo/settings/wire";
import { Array as Arr, Predicate } from "effect";
import type { ReadonlyRecord } from "effect/Record";
import {
  type AppHistories,
  type AppHostRead,
  type AppInboxItems,
  type AppInboxStarts,
  type AppManagerChat,
  type AppManagerChatThread,
  type AppMemories,
  type AppMessageSends,
  type AppPoolThreads,
  type AppProviderKeyList,
  type AppQueuedMessageSend,
  type AppRefusedMessageSend,
  type AppState,
  type AppStateDelivery,
  type AppStateRead,
  type AppStateSnapshot,
  type AppTranscript,
  memoriesHolder,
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
import { threadMissesReplies } from "./thread-view.js";

function adoptAppStateDelivery(
  held: AppStateSnapshot,
  delivery: AppStateDelivery,
): AppStateSnapshot {
  return delivery.version < held.version ? held : withAppStateDelivery(held, delivery);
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

export const selectTasks = (state: AppStateSnapshot) => state.tasks;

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

export const selectManagerThreads = (accountId: string) => (state: AppStateSnapshot) =>
  state[LIVE_READ.MANAGER_THREADS][accountId];

export const selectManagerChatPins = (agentId: string) => (state: AppStateSnapshot) =>
  state[LIVE_READ.MANAGER_CHAT_PINS][agentId];

type RowsRead<Kind extends PoolKind> = AppHostRead<readonly PoolKindRows[Kind][]>;

export const selectPinnedMessages = (agentId: string) => (state: AppStateSnapshot) =>
  // SAFETY: the pool lays a message key's rows from that kind alone (`heldPoolRows`).
  state[LIVE_READ.POOL_ROWS][POOL_KIND.MESSAGE]?.[POOL_INDEX.PINNED]?.[agentId] as
    | RowsRead<typeof POOL_KIND.MESSAGE>
    | undefined;

export const selectListedThreads = (accountId: string) => (state: AppStateSnapshot) =>
  // SAFETY: the pool lays a thread key's rows from that kind alone (`heldPoolRows`).
  state[LIVE_READ.POOL_ROWS][POOL_KIND.MANAGER_THREAD]?.[POOL_INDEX.WHOLE]?.[accountId] as
    | RowsRead<typeof POOL_KIND.MANAGER_THREAD>
    | undefined;

export const selectMcpClients = (accountId: string) => (state: AppStateSnapshot) =>
  state[LIVE_READ.MCP_CLIENTS][accountId];

export const selectGitHubToken = (accountId: string) => (state: AppStateSnapshot) =>
  state[LIVE_READ.GITHUB_TOKEN][accountId];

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

const selectStoredExperimentChoices = (state: AppState): ExperimentChoices =>
  state.settings?.experiments ?? NO_EXPERIMENTS;

const selectExperimentChoices = memoizedSelect(
  (state: AppState) => [selectStoredExperimentChoices(state)],
  (choices: ExperimentChoices): AccountExperimentChoices => accountExperimentChoices(choices),
);

export const selectAdminAccess = (state: AppStateSnapshot): boolean => state.access.admin === true;

export const selectAdminAccessPending = (state: AppStateSnapshot): boolean =>
  state.access.pending === true;

export interface SupportAccessStanding {
  readonly granted: boolean;
  readonly grantable: boolean;
  readonly words: string | undefined;
}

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

function keyedSelect<Key, State>(
  selectOf: (key: Key) => (state: State) => boolean,
): (key: Key) => (state: State) => boolean {
  const selects = new Map<Key, (state: State) => boolean>();

  return (key) => {
    const held = selects.get(key) ?? selectOf(key);
    selects.set(key, held);

    return held;
  };
}

export const selectSyncApplied = keyedSelect(
  (family: SyncSwitch) => (state: AppState) => state.syncApplied.includes(family),
);

export type ItemMarked = ReadonlyMap<string, ManagerChatLiveMessage>;

const NO_ITEM_MARKED: ItemMarked = new Map();

function itemRowsOf(state: AppState, itemId: string): readonly PoolRow[] | undefined {
  return state[LIVE_READ.POOL_ROWS][POOL_KIND.MESSAGE]?.[POOL_INDEX.ITEM]?.[itemId]?.rows;
}

function itemMarked(held: readonly (readonly PoolRow[] | undefined)[]): ItemMarked {
  const marked = new Map<string, ManagerChatLiveMessage>();

  for (const rows of held) {
    for (const row of rows ?? []) {
      // SAFETY: the pool lays a message key's rows from that kind alone (`heldPoolRows`).
      const message = row as PooledMessage;

      if (message.seq !== UNSEQUENCED) marked.set(message.id, chatMessageOfRow(message));
    }
  }

  return marked;
}

export function selectItemMarks(itemIds: readonly string[]): (state: AppState) => ItemMarked {
  return memoizedSelect(
    (state: AppState): [boolean, ...(readonly PoolRow[] | undefined)[]] => {
      const kept = state.syncApplied.includes(SYNC_FAMILY.MESSAGES.switch);

      return [kept, ...(kept ? itemIds.map((itemId) => itemRowsOf(state, itemId)) : [])];
    },
    (kept, ...held) => (kept ? itemMarked(held) : NO_ITEM_MARKED),
  );
}

export function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

export const selectExperiment = keyedSelect(
  (experiment: AccountExperiment) => (state: AppState) =>
    experimentOn(selectExperimentChoices(state), experiment),
);

export const selectExperimentSwitch = keyedSelect(
  (experiment: AccountExperiment) => (state: AppState) =>
    experimentSwitchOn(selectExperimentChoices(state), experiment),
);

export const selectShownInboxViews = (state: AppState): readonly InboxView[] =>
  shownInboxViews(selectExperimentChoices(state));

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

function isPlainArray<T>(value: T): value is T & readonly unknown[] {
  return Arr.isArray(value) && value.length === Object.keys(value).length;
}

function isObject<T>(value: T): value is T & object {
  return Predicate.isObjectOrArray(value);
}

function isPlainObject<T>(value: T): value is T & ReadonlyRecord<string, unknown> {
  if (!isObject(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

export function shareAppState<T>(held: T, next: T, depth = 0): T {
  if (held === next) return next;

  if (depth > SHARE_DEPTH) return next;
  const array = isPlainArray(held) && isPlainArray(next);

  if (!array && !(isPlainObject(held) && isPlainObject(next))) return next;

  if (!array && itemId(held) !== itemId(next)) return next;
  // SAFETY: both are plain arrays or plain objects, each read by its own keys.
  const before = held as ReadonlyRecord<string, unknown>;
  // SAFETY: both are plain arrays or plain objects, each read by its own keys.
  const after = next as ReadonlyRecord<string, unknown>;
  const heldSize = array ? held.length : Object.keys(before).length;
  const nextKeys = array ? undefined : Object.keys(after);
  // SAFETY: `nextKeys` is absent only where `array` holds, so `next` is a plain array.
  const nextSize = nextKeys?.length ?? (next as readonly unknown[]).length;
  let partners: ReadonlyMap<string, unknown> | undefined;
  let members: ReadonlySet<unknown> | undefined;
  const parts: unknown[] = [];
  let keptHeld = 0;
  let keptNext = 0;

  for (let at = 0; at < nextSize; at++) {
    const key = nextKeys?.[at] ?? at;
    const nextItem = after[key];
    const placed = before[key];
    const id = !array || placed === nextItem ? undefined : itemId(nextItem);
    const moved = id !== undefined && itemId(placed) !== id;

    if (moved) {
      // SAFETY: `id` is found only where `array` holds, so `held` is a plain array.
      partners ??= heldById(held as readonly unknown[]);
    }

    const heldItem = moved ? partners?.get(id) : placed;

    const unplaced = heldItem !== nextItem && array && id === undefined && isObject(nextItem);

    if (unplaced) {
      members ??= new Set(held);
    }

    const known = heldItem === nextItem || (unplaced && members?.has(nextItem) === true);

    const shared =
      known || !isObject(heldItem) || !isObject(nextItem)
        ? nextItem
        : shareAppState(heldItem, nextItem, depth + 1);

    parts.push(shared);

    if (shared === placed && (array ? at < heldSize : Object.hasOwn(before, key))) keptHeld++;

    if (shared === nextItem) keptNext++;
  }

  if (keptHeld === heldSize && nextSize === heldSize) {
    return held;
  }

  if (keptNext === nextSize) return next;

  // SAFETY: the copy is `next`'s shape, by its keys in its order, each part `next`'s or one equal to it.
  return (
    array ? parts : Object.fromEntries(nextKeys?.map((key, at) => [key, parts[at]]) ?? [])
  ) as T;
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
    model: agent.model,
    workspaceId: agent.workspaceId,
    repository: agent.repository,
    ...(agent.kind === undefined ? undefined : { kind: agent.kind }),
    ...(agent.face === undefined ? undefined : { face: agent.face }),
    ...(agent.isPrivate === true ? { isPrivate: true } : undefined),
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

interface ChoosingWorkspace {
  readonly id: string;
  readonly experiments?: readonly { readonly experiment: string; readonly on: boolean }[];
}

export function workspaceExperimentChoices(
  workspaces: readonly ChoosingWorkspace[],
  workspaceId: string | undefined,
): WorkspaceExperimentChoices {
  if (workspaceId === undefined) return NO_WORKSPACE_EXPERIMENTS;
  const workspace = workspaces.find((each) => each.id === workspaceId);

  return workspace === undefined
    ? NO_WORKSPACE_EXPERIMENTS
    : workspaceExperimentChoicesFrom(workspace.experiments);
}

function workspaceExperimentOnIn(
  state: AppStateSnapshot | undefined,
  workspaceId: string | undefined,
  experiment: WorkspaceExperiment,
): boolean {
  const workspaces = state?.tasks.workspaces ?? [];

  return experimentOn(workspaceExperimentChoices(workspaces, workspaceId), experiment);
}

export function selectWorkspaceExperiment(
  workspaceId: string | undefined,
  experiment: WorkspaceExperiment,
): (state: AppStateSnapshot) => boolean {
  return (state) => workspaceExperimentOnIn(state, workspaceId, experiment);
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

export function selectTaskHistory(
  taskId: string,
): (state: AppStateSnapshot) => AppHistories[string] | undefined {
  return (state) => state[LIVE_READ.HISTORY][taskId];
}

export function selectManagerChat(
  agentId: string,
): (state: AppStateSnapshot) => AppHostRead<AppManagerChat> | undefined {
  return (state) => state[LIVE_READ.MANAGER_CHAT][agentId];
}

export function selectManagerChatThread(
  agentId: string,
  root: string,
): (state: AppStateSnapshot) => AppHostRead<AppManagerChatThread> | undefined {
  return (state) => state[LIVE_READ.MANAGER_CHAT_THREAD][agentId]?.[root];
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

const selectMessagesApplied = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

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

function selectDeviceChat(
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

function selectDeviceThread(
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

export function selectHeldChat(
  agentId: string,
): (state: AppStateSnapshot) => AppHostRead<AppManagerChat> | undefined {
  const device = selectDeviceChat(agentId);
  const service = selectManagerChat(agentId);

  return (state) => (selectMessagesApplied(state) ? device(state) : service(state));
}

function namesNoRoot(read: AppHostRead<AppManagerChatThread> | undefined): boolean {
  return read?.rows !== undefined && read.kept !== true && read.rows.root?.threadRoot !== null;
}

export function selectThreadOnDevice(
  agentId: string,
  root: string,
): (state: AppStateSnapshot) => boolean {
  const device = selectDeviceThread(agentId, root);

  return (state) => selectMessagesApplied(state) && !namesNoRoot(device(state));
}

export function selectHeldChatThread(
  agentId: string,
  root: string,
): (state: AppStateSnapshot) => AppHostRead<AppManagerChatThread> | undefined {
  const device = selectDeviceThread(agentId, root);
  const service = selectManagerChatThread(agentId, root);

  return (state) => {
    if (!selectMessagesApplied(state)) return service(state);
    const read = device(state);

    return namesNoRoot(read) ? service(state) : read;
  };
}

export function heldChatThreads(
  state: AppStateSnapshot,
  agentId: string,
): readonly AppHostRead<AppManagerChatThread>[] {
  const pooled = selectMessagesApplied(state) ? state[LIVE_READ.POOL_THREAD][agentId] : undefined;

  return [
    ...Object.keys(pooled ?? {}).flatMap((root) => selectDeviceThread(agentId, root)(state) ?? []),
    ...Object.values(state[LIVE_READ.MANAGER_CHAT_THREAD][agentId] ?? {}),
  ];
}

export function selectModels(
  workspaceId: string | undefined,
): (state: AppStateSnapshot) => AppHostRead<ModelsAnswer> | undefined {
  return (state) => {
    const accountId = signedInAccountId(state.account);

    return accountId === undefined || workspaceId === undefined
      ? undefined
      : state[LIVE_READ.MODELS][accountId]?.[workspaceId];
  };
}

export function selectProviderKeys(
  workspaceId: string | undefined,
): (state: AppStateSnapshot) => AppHostRead<AppProviderKeyList> | undefined {
  return (state) => {
    const accountId = signedInAccountId(state.account);

    return accountId === undefined || workspaceId === undefined
      ? undefined
      : state[LIVE_READ.PROVIDER_KEYS][accountId]?.[workspaceId];
  };
}

export function selectIntegrations(
  workspaceId: string | undefined,
): (state: AppStateSnapshot) => AppHostRead<IntegrationStatusesAnswer> | undefined {
  return (state) =>
    workspaceId === undefined ? undefined : state[LIVE_READ.INTEGRATIONS][workspaceId];
}

export function selectWorkspaceAutomations(
  workspaceId: string,
): (state: AppStateSnapshot) => AppStateSnapshot[typeof LIVE_READ.AUTOMATIONS][string] | undefined {
  return (state) => state[LIVE_READ.AUTOMATIONS][workspaceId];
}

export function selectAutomationRuns(
  automationId: string,
): (
  state: AppStateSnapshot,
) => AppStateSnapshot[typeof LIVE_READ.AUTOMATION_RUNS][string] | undefined {
  return (state) => state[LIVE_READ.AUTOMATION_RUNS][automationId];
}

export function selectWorkspaceRuns(
  workspaceId: string,
): (
  state: AppStateSnapshot,
) => AppStateSnapshot[typeof LIVE_READ.AUTOMATION_WORKSPACE_RUNS][string] | undefined {
  return (state) => state[LIVE_READ.AUTOMATION_WORKSPACE_RUNS][workspaceId];
}

export function selectWorkspaceMemories(
  workspaceId: string,
  managerId?: string,
): (state: AppStateSnapshot) => AppMemories[string][string] | undefined {
  return (state) => state[LIVE_READ.MEMORIES][workspaceId]?.[memoriesHolder(managerId)];
}

const NO_CHAT_ASKS: ReadonlyMap<string, InboxItem> = new Map();

export function selectManagerChatAsks(
  managerId: string,
): (state: AppStateSnapshot) => ReadonlyMap<string, InboxItem> {
  return memoizedSelect(
    (state: AppStateSnapshot) => [
      state[LIVE_READ.MANAGER_CHAT][managerId]?.rows?.asks,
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

export function selectAgentDefault(
  workspaceId: string | undefined,
): (state: AppStateSnapshot) => ModelChoice | undefined {
  return (state) => {
    const accountId = signedInAccountId(state.account);

    if (accountId === undefined || workspaceId === undefined) return undefined;
    const preferences = state[LIVE_READ.ACCOUNT_PREFERENCES][accountId]?.[workspaceId];

    if (preferences?.rows === undefined && preferences?.failed !== true) return undefined;

    return agentDefaultOf(
      preferences?.rows?.agent,
      state[LIVE_READ.MODELS][accountId]?.[workspaceId] ?? {},
    );
  };
}

export function selectRepositoryList(
  scope: string,
): (state: AppStateSnapshot) => AppHostRead<GitHubRepositoriesAnswer> | undefined {
  return (state) => state[LIVE_READ.REPOSITORY_LISTS][scope];
}
