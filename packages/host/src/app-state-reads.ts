/**
 * app-state-reads.ts -- what a window reads of the host's document over its bridge: the one rule a delivery is adopted by, the following of the document from its first whole read, the selects a surface reads one slice through, and the Inbox's holders read from it.
 *
 * The panel reads these through `@repo/panel`'s `use-app-state.ts`, which
 * writes each reading into its Query client, and the Expo app through a
 * Query client of its own (`apps/mobile/src/host/app-state-query.ts`), so
 * what the document means to a reader is said once here, beneath both, and
 * neither carries the other's React.
 */

import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import { agentDefaultOf } from "@repo/features/account-preferences-live";
import {
  type AgentTranscriptKey,
  INBOX_SCOPE_KIND,
  type SendingMessage,
} from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { GitHubRepositoriesAnswer } from "@repo/features/github-repositories-wire";
import type { InboxFields, InboxItemReads } from "@repo/features/inbox-digest";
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
import type { InboxItem } from "@repo/features/inbox-wire";
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import { LIVE_READ } from "@repo/features/live-wire";
import { agentName } from "@repo/features/model-label";
import type { ModelChoice, ModelsAnswer } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { TaskRunsOnRequest, TaskSummary } from "@repo/features/task-wire";
import type { TaskListParts } from "@repo/features/tasks-view";
import { HOST_LIVE, TASKS_READ } from "@repo/features/tasks-view";
import { formatInstant } from "@repo/features/time-format";
import {
  type AccountExperiment,
  type AccountExperimentChoices,
  accountExperimentChoices,
  type ExperimentChoices,
  experimentOn,
  type HostCapability,
  NO_EXPERIMENTS,
  NO_WORKSPACE_EXPERIMENTS,
  newAgentServersOffFrom,
  type WorkspaceExperiment,
  type WorkspaceExperimentChoices,
  workspaceExperimentChoicesFrom,
} from "@repo/settings";
import { type AppSettingsView, appSettingsView } from "@repo/settings/wire";
import { Predicate } from "effect";
import type { ReadonlyRecord } from "effect/Record";
import {
  type AppHistories,
  type AppHostRead,
  type AppInboxItems,
  type AppManagerChat,
  type AppMemories,
  type AppState,
  type AppStateDelivery,
  type AppStateRead,
  type AppStateSnapshot,
  type AppTranscript,
  memoriesHolder,
  OWN_TRANSCRIPT,
  sharesUsageData,
  withAppStateDelivery,
} from "./app-state.js";
import { HELD_STANDING, type HeldStanding, heldRead } from "./held-read.js";

/**
 * The one rule a window adopts a delivery by. A delivery older than the one
 * held is dropped and nothing else is: the version rises with the document,
 * and a delivery that repeats it is this window's own facts having moved — its
 * mode, or the display under it — which the document does not number.
 *
 * What is adopted keeps the identity of every part of the held document a
 * delivery did not move (`withAppStateDelivery`): an entry it does not name
 * is the very object held, and one it names keeps every part of it that
 * said nothing new. A delivery crossed into this window as text, so without
 * that every memo and comparison keyed on what it carried would miss, and
 * every reader redraw, whatever moved.
 */
function adoptAppStateDelivery(
  held: AppStateSnapshot,
  delivery: AppStateDelivery,
): AppStateSnapshot {
  return delivery.version < held.version ? held : withAppStateDelivery(held, delivery);
}

/** The bridge's two reads of the document: the whole of it on request, and what moved on every change. */
export interface AppStateBridgeReads {
  readonly requestAppState: () => Promise<AppStateRead>;
  readonly onAppState: (listener: (delivery: AppStateDelivery) => void) => () => void;
}

/** A window's following of the document: its first whole read written, what it holds now, and how it stops. */
export interface FollowedAppState {
  /** Settles once the first whole read is written, and fails where the bridge refused it. */
  readonly written: Promise<void>;
  /** The document as last adopted, for a reader that writes it again; none before the first read answers. */
  readonly held: () => AppStateSnapshot | undefined;
  readonly stop: () => void;
}

/** A reader of what crosses beside the document: the task list's lists. */
export interface AppStateBeside {
  /** Each delivery, as it arrives. */
  readonly heard: (delivery: AppStateDelivery) => void;
  /** The lists a whole read answers beside the document `read`, before the document is written. */
  readonly read: (read: AppStateSnapshot, taskList: TaskListParts) => void;
}

/**
 * Follows the document over `bridge` into `write`, from the moment it is
 * called until it is stopped: the first whole read, then each delivery laid
 * over what is held, handed beside the document it made so a reader of what
 * moved (`task-list-following.ts`) reads the delivery rather than the whole.
 *
 * A delivery is what moved since the last one sent, not the whole document,
 * and names no version it was built on, so it is laid only over a whole
 * read asked after subscribing: one heard before that read answers waits
 * for it and is laid over it then (`adoptAppStateDelivery`). A refused read
 * leaves the deliveries waiting, and the next one heard asks for the whole
 * document again, rather than lay them over a document they were not built
 * on, such as an older read or another account's; the refusal is said
 * through `report`. Note that the read is asked after the subscription
 * stands, so a delivery sent while it is in flight is heard.
 *
 * What crosses beside the document, the task list's lists, is handed to
 * `beside` (`task-list-following.ts`), which keeps its own order: each
 * delivery the moment it arrives, before it is laid and whether or not a
 * whole read stands to lay it over, and each whole read's lists before the
 * document it came with is written. The document held is the read's alone,
 * never the lists beside it.
 */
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
      ({ taskList, ...read }) => {
        reading = false;

        if (!following) return undefined;

        if (taskList !== undefined) beside?.read(read, taskList);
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

/**
 * What a surface reads of the document, each a `select` for
 * `useQuery({ ...appStateQuery, select })`: one top-level slice, or one
 * answer made from one. Each is a module-level function, so its reference
 * stands still from render to render and Query runs it again only when the
 * document moves, as the docs' Render Optimizations guide asks of `select`.
 */
export const selectRun = (state: AppStateSnapshot) => state.run;
export const selectAccount = (state: AppStateSnapshot) => state.account;

/** Who is signed in, by the id and the address main's document names; none while none is. */
export interface SignedInAccount {
  readonly id: string | undefined;
  readonly email: string;
}

/** The account signed in, read for a `select` or from the document as it stands; none while none is. */
export const selectSignedIn = (state: AppStateSnapshot | undefined): SignedInAccount | undefined =>
  state?.account.status === ACCOUNT_STATUS.SIGNED_IN
    ? { id: state.account.id, email: state.account.email }
    : undefined;

/**
 * Whether two readings name one account: by id where both name one, else by
 * address. Note that an account signed in before its id is read names only
 * its address, so a refresh that brings the id is still that account.
 */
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

/** What main holds of the account's tasks but the list itself, which a window reads from its task list's collections. */
export const selectTasks = (state: AppStateSnapshot) => state.tasks;

export const selectInbox = (state: AppStateSnapshot) => state.inbox;
export const selectInboxWaiting = (state: AppStateSnapshot) => state.inbox.waiting;
export const selectInboxTasks = (state: AppStateSnapshot) => state.inbox.tasks;
export const selectFailedRuns = (state: AppStateSnapshot) => state.inbox.failedRuns;

export const selectMachineCommands = (state: AppStateSnapshot) => state.machineCommands;

/** The device this Mac claims commands as for the account signed in; none before it joined for it, or where the platform runs no commands. */
export const selectMachineCommandDevice = (state: AppStateSnapshot) =>
  state.machineCommands.deviceId;

export const selectNotifications = (state: AppStateSnapshot) => state.notifications;
export const selectNetwork = (state: AppStateSnapshot) => state.network;
export const selectSessionReplay = (state: AppStateSnapshot) => state.sessionReplay;
export const selectPortForwarding = (state: AppStateSnapshot) => state.portForwarding;
export const selectMirrors = (state: AppStateSnapshot) => state.mirrors;
export const selectVoiceCall = (state: AppStateSnapshot) => state.voiceCall;

/** The Manager chat threads the account is in, their newest page as the host follows it for it (`ACT_KIND.AGENTS_MANAGER_THREADS_FOLLOW`); none until read. */
export const selectManagerThreads = (accountId: string) => (state: AppStateSnapshot) =>
  state[LIVE_READ.MANAGER_THREADS][accountId];

/** The apps the account let in over MCP, the command-line tool's sign-in among them, as the host follows them for it; none until read. */
export const selectMcpClients = (accountId: string) => (state: AppStateSnapshot) =>
  state[LIVE_READ.MCP_CLIENTS][accountId];

/** What a window shows may be behind for: this machine offline, the service not answering, or live updates catching up, the machine's own network first, since nothing else can be read without it. */
export const LIVE_MARK = {
  MAC_OFFLINE: "mac-offline",
  SERVICE_OFFLINE: "service-offline",
  CATCHING_UP: "catching-up",
} as const;

export type LiveMark = (typeof LIVE_MARK)[keyof typeof LIVE_MARK];

/** Each mark's word and the hint that says why, which the panel's Offline pill and the iOS app's offline notice say alike. */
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

/** What may be behind now, or none, which redraws its readers only as it turns. */
export const selectLiveMark = (state: AppStateSnapshot): LiveMark | undefined => {
  const { network } = state;

  if (!network.online) return LIVE_MARK.MAC_OFFLINE;

  if (!network.reachable) return LIVE_MARK.SERVICE_OFFLINE;

  if (state.tasks.live === HOST_LIVE.CATCHING_UP) return LIVE_MARK.CATCHING_UP;

  return undefined;
};

/** Where the task list's read stands: not yet asked, on its way, read, or refused. */
export const selectTaskListStatus = (state: AppStateSnapshot) => state.tasks.listStatus;

/** Whether the task list's lists have been drawn, so a reader of its agents or pull requests can tell none from none read yet. */
export const selectTaskListListed = (state: AppStateSnapshot): boolean =>
  state.tasks.listed === true;

/** The account's workspaces, which tell their readers only as the list moves, not as the tasks beside it do. */
export const selectWorkspaces = (state: AppStateSnapshot) => state.tasks.workspaces;

/**
 * Whether the first read has answered with settings: nothing is drawn over
 * a document without them, and the window reports itself painted on the
 * first that holds them.
 */
export const selectSettingsHeld = (state: AppStateSnapshot): boolean =>
  state.settings !== undefined;

/** The settings as the panel draws them. */
export const selectAppSettingsView = (state: AppStateSnapshot): AppSettingsView | undefined =>
  state.settings === undefined ? undefined : appSettingsView(state.settings);

/** Whether this device shares usage data, undefined before the settings are read (`sharesUsageData`). */
export const selectSharesUsageData = (state: AppStateSnapshot): boolean | undefined =>
  sharesUsageData(state);

/** Whether the account keeps an Inbox (`@repo/settings`'s `inbox`): every window draws it but the account's that turned it off; signed out, or before the settings are read, it stands. */
export const selectInboxOn = (state: AppState): boolean => state.settings?.stored.inbox !== false;

/** The MCP servers a new agent starts switched off (`@repo/settings`'s `newAgentServersOff`); signed out, or before the settings are read, none. */
export const selectNewAgentServersOff = (state: AppStateSnapshot): readonly string[] =>
  newAgentServersOffFrom(state.settings?.stored.newAgentServersOff);

/** Every experiment the account chose as its store holds them, a workspace experiment's old choice among them; signed out, every one is off. Read only to combine with a workspace's (`workspace-experiments.ts`). */
export const selectStoredExperimentChoices = (state: AppState): ExperimentChoices =>
  state.settings?.experiments ?? NO_EXPERIMENTS;

/** Every experiment of its own the account chose; signed out, every one is off. A workspace experiment is the workspace's, read through `workspace-experiments.ts`. */
const selectExperimentChoices = memoizedSelect(
  (state: AppState) => [selectStoredExperimentChoices(state)],
  (choices: ExperimentChoices): AccountExperimentChoices => accountExperimentChoices(choices),
);

/** Whether the signed-in account is an admin; signed out, or where the host's read of it failed, none is. */
export const selectAdminAccess = (state: AppStateSnapshot): boolean => state.access.admin === true;

/** Whether the account's access is still being read, as it is for a moment after a sign-in or a launch. */
export const selectAdminAccessPending = (state: AppStateSnapshot): boolean =>
  state.access.pending === true;

/** Where the member's grant of support access stands, as Settings' row reads it on every client. */
export interface SupportAccessStanding {
  /** Whether a grant stands now, so the row's press revokes it. */
  readonly granted: boolean;
  /** Whether a grant may be offered: not while a maintainer is already signed in as the member, since the service refuses one then, nor before the access is read, since a grant standing unread would be extended. */
  readonly grantable: boolean;
  /** What the row says beside it: until when a grant stands, or what granting means. */
  readonly words: string;
}

/**
 * The member's grant of support access read at `now`, in epoch
 * milliseconds: whether it stands and until when, and whether a grant may
 * be offered. A revoke is always offered where one stands, and ends a
 * maintainer's sign-in.
 */
export function supportAccessStanding(state: AppStateSnapshot, now: number): SupportAccessStanding {
  const until = state.access.supportAccessUntil;
  const granted = until !== undefined && until > now;

  const impersonated =
    state.account.status === ACCOUNT_STATUS.SIGNED_IN && state.account.impersonated === true;

  return {
    granted,
    grantable: !granted && !impersonated && state.access.pending !== true,
    words: granted
      ? `The ${PRODUCT_NAME} team can sign in as you until ${formatInstant(until)}.`
      : `Let the ${PRODUCT_NAME} team sign in as you to help.`,
  };
}

const experimentSelects = new Map<AccountExperiment, (state: AppState) => boolean>();

/**
 * Whether the signed-in account has one of its own experiments on: the one
 * way an account experiment's row, command, and place ask. A workspace
 * experiment is asked of the workspace (`useWorkspaceExperiment`), so this
 * takes none. One function per experiment, made once and kept, so the
 * `select` a surface hands Query stands still from render to render. Signed
 * out, every experiment is off.
 */
export function selectExperiment(experiment: AccountExperiment): (state: AppState) => boolean {
  const held = experimentSelects.get(experiment);

  if (held !== undefined) return held;

  const select = (state: AppState): boolean =>
    experimentOn(selectExperimentChoices(state), experiment);

  experimentSelects.set(experiment, select);

  return select;
}

const capabilitySelects = new Map<HostCapability, (state: AppStateSnapshot) => boolean>();

/**
 * Whether the platform this window runs on offers one capability: the one
 * way a platform feature's tab, command, or button asks whether to stand at
 * all. One function per capability, made once and kept, as
 * `selectExperiment`'s are.
 */
export function selectCapability(capability: HostCapability): (state: AppStateSnapshot) => boolean {
  const held = capabilitySelects.get(capability);

  if (held !== undefined) return held;
  const select = (state: AppStateSnapshot): boolean => state.run.capabilities.includes(capability);
  capabilitySelects.set(capability, select);

  return select;
}

/**
 * A `select` whose answer is made once per change to the parts of the
 * document it reads, for every reader: `inputs` names those parts, and
 * `derive` is run again only when one of them is a new object. Note that
 * the last answer is kept rather than one per reader, because every reader
 * of a window reads the one document, so a delivery that moved none of the
 * parts hands each the same object. For an answer Query's structural
 * sharing cannot keep, such as a `Map` or a `Set`, which would otherwise be
 * made anew, and redraw its reader, on every delivery to any slice.
 * `State` is the document it reads: a window's snapshot, or main's own
 * document where a reader there names `AppState`.
 */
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

/** How deep `shareAppState` compares before it takes the new value whole, as Query's own `replaceEqualDeep` stops. */
const SHARE_DEPTH = 500;

/** The id an array's item goes by, where it is a plain object carrying one as a string. */
function itemId<T>(item: T): string | undefined {
  if (!isPlainObject(item)) return undefined;
  const id = item["id"];

  return Predicate.isString(id) ? id : undefined;
}

/** The items of `held` that go by an id, by it, so an item is laid over its own and not over whichever stood in its place. */
function heldById<T>(held: readonly T[]): ReadonlyMap<string, T> {
  const byId = new Map<string, T>();

  for (const item of held) {
    const id = itemId(item);

    if (id !== undefined && !byId.has(id)) byId.set(id, item);
  }

  return byId;
}

/** Whether `value` is an array with no holes and no keys of its own beside its items. */
function isPlainArray<T>(value: T): value is T & readonly unknown[] {
  return Array.isArray(value) && value.length === Object.keys(value).length;
}

/** Whether `value` is an object of any kind, which a walk may go into. */
function isObject<T>(value: T): value is T & object {
  return Predicate.isObjectOrArray(value);
}

/** Whether `value` is an object literal's kind: one made by `{}` or with no prototype at all. */
function isPlainObject<T>(value: T): value is T & ReadonlyRecord<string, unknown> {
  if (!isObject(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

/**
 * The document query's structural sharing (`structuralSharing`), for the
 * document's writes and every reader's `select` answer alike, since Query
 * hands a reader's options to the one query they share. It is Query's own
 * `replaceEqualDeep` but for one answer: a node that changed and is made
 * wholly of `next`'s own parts is `next`'s node itself, not a copy of it.
 *
 * Note that this is what keeps a reader on the document's own objects.
 * `replaceEqualDeep` answers a changed node with a copy, so a reader's answer
 * over a slice comes to hold copies equal to the document's nodes but never
 * identical; each write then compares the reader's copies with the
 * document's nodes deeply, and as more of the slice moves, every push walks
 * all of it once per reader (a renderer up for an hour spent 13% of a core
 * there). Answering `next`'s node keeps the next comparison
 * stopping at the first identical object. A node with any part kept from
 * `held` is still a copy, so a write's unchanged parts keep their identity.
 * An array's items that carry an `id` are laid over the held item of the
 * same id, so a thread landing at the Inbox's head, or a workspace's list
 * standing in for another's, shares by identity rather than walking each
 * row into its neighbor.
 */
export function shareAppState<T>(held: T, next: T, depth = 0): T {
  if (held === next) return next;

  if (depth > SHARE_DEPTH) return next;
  const array = isPlainArray(held) && isPlainArray(next);

  if (!array && !(isPlainObject(held) && isPlainObject(next))) return next;
  // SAFETY: both are plain arrays or plain objects, each read by its own keys.
  const before = held as ReadonlyRecord<string, unknown>;
  // SAFETY: both are plain arrays or plain objects, each read by its own keys.
  const after = next as ReadonlyRecord<string, unknown>;
  // SAFETY: where `array` holds, both are plain arrays.
  const heldSize = array ? (held as readonly unknown[]).length : Object.keys(before).length;
  const nextKeys = array ? undefined : Object.keys(after);
  // SAFETY: `nextKeys` is absent only where `array` holds, so `next` is a plain array.
  const nextSize = nextKeys?.length ?? (next as readonly unknown[]).length;
  let partners: ReadonlyMap<string, unknown> | undefined;
  const parts: unknown[] = [];
  let keptHeld = 0;
  let keptNext = 0;

  for (let at = 0; at < nextSize; at++) {
    const key = nextKeys?.[at] ?? at;
    const nextItem = after[key];
    const placed = before[key];
    const id = !array || placed === nextItem ? undefined : itemId(nextItem);
    // Note that the item at the same place is its partner wherever it goes by the same id, so a row edited in place builds no map, and a held row whose id repeats an earlier one's keeps its own partner.
    const moved = id !== undefined && itemId(placed) !== id;

    // Note that an item with an id is laid over the held item of that id, never the one that stood at its place, because a list a row joined or left at its head would otherwise lay every row over its neighbor and hold copies of all of them.
    if (moved) {
      // SAFETY: `id` is found only where `array` holds, so `held` is a plain array.
      partners ??= heldById(held as readonly unknown[]);
    }

    const heldItem = moved ? partners?.get(id) : placed;

    // Note that a part that is the same, or no object on either side, needs no walk of its own.
    const shared =
      heldItem === nextItem || !isObject(heldItem) || !isObject(nextItem)
        ? nextItem
        : shareAppState(heldItem, nextItem, depth + 1);

    parts.push(shared);

    if (shared === placed && (array ? at < heldSize : Object.hasOwn(before, key))) keptHeld++;

    if (shared === nextItem) keptNext++;
  }

  if (keptHeld === heldSize && nextSize === heldSize) {
    // SAFETY: every part of `held` was kept as the same part of `next`, and they are as many, so `held` is `next` in another node.
    return held as T;
  }

  if (keptNext === nextSize) return next;

  // SAFETY: the copy is `next`'s shape, by its keys in its order, each part `next`'s or one equal to it.
  return (
    array ? parts : Object.fromEntries(nextKeys?.map((key, at) => [key, parts[at]]) ?? [])
  ) as T;
}

/**
 * A keeper of one reader's last answer: each answer laid over the one
 * before it (`shareAppState`), so an answer equal to the last is the last
 * itself, as a list handed the same array keeps its rows. Note that it holds
 * its answer in its own closure, for a hook to keep in state, rather than in
 * a ref written during render.
 */
export function answerKeeper<T>(): (next: T) => T {
  let held: { readonly answer: T } | undefined;

  return (next) => {
    const answer = held === undefined ? next : shareAppState(held.answer, next);
    held = { answer };

    return answer;
  };
}

/** No task's feed read: the feed before it first answers. */
const NO_INBOX_READS: InboxItemReads = new Map();

/** The account's feed of every item: each task's items by the task's id. */
function feedReads(feed: AppStateSnapshot[typeof LIVE_READ.INBOX_ITEMS]): InboxItemReads {
  const rows = feed.rows;

  return rows === undefined ? NO_INBOX_READS : new Map(Object.entries(rows[INBOX_SCOPE_KIND.TASK]));
}

/**
 * What the Inbox groups its holders by of the document: the account's feed,
 * each task's items by the task's id, the tasks holding items, the task
 * whose item changed latest first, and, while the task list is still read or
 * drawn, the tasks the phone kept beside its kept Inbox (`AppInboxRead`'s
 * `keptHolders`), which stand in for the list's own until it is drawn; and
 * each agent on no task holding items, a Manager among them, its items by
 * the agent's id (`AppInboxItems`' `agents`).
 */
export interface InboxHoldings<Item extends InboxFields = InboxItem> {
  readonly read: ReadonlyMap<string, readonly Item[]>;
  readonly tasks: readonly { readonly taskId: string }[];
  readonly keptHolders: readonly TaskSummary[];
  readonly agents: Readonly<Record<string, readonly Item[]>>;
  /** That the feed's items are kept on disk and read through live queries (`AppInboxRead`'s `stored`), so `read` and `agents` hold none of them. */
  readonly stored?: true;
}

/** No agent on no task holding items: the feed before it first answers, and a service's from before it carried them. */
const NO_AGENT_ITEMS: Readonly<Record<string, readonly InboxItem[]>> = {};

/** No task kept beside the Inbox: what the holdings name once the task list is drawn, or where nothing was kept. */
const NO_KEPT_HOLDERS: readonly TaskSummary[] = [];

/** Whether the task list is still being read or drawn, so a window has none of its tasks to group under yet. */
function taskListPending(listStatus: AppStateSnapshot["tasks"]["listStatus"]): boolean {
  return listStatus === TASKS_READ.IDLE || listStatus === TASKS_READ.READING;
}

/** The tasks the feed's items are on, the task whose item changed latest first, as the account's read of what waits lists them. */
function tasksOfFeed(read: InboxItemReads): readonly { readonly taskId: string }[] {
  return [...read]
    .flatMap(([taskId, items]) =>
      items.length === 0
        ? []
        : [{ taskId, updatedAt: Math.max(...items.map((item) => item.updatedAt)) }],
    )
    .sort((one, other) => other.updatedAt - one.updatedAt);
}

/**
 * What the Inbox groups its holders by (`InboxHoldings`), as a `select`,
 * made anew only as the feed or the host's read of what waits moves. Note
 * that while the feed's rows are still the ones the phone kept and that read
 * has named no task yet, the tasks are the kept rows' own, since that read
 * keeps nothing on the phone and answers only over the network, so a launch
 * draws its kept rows at once rather than after a round trip.
 */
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

/** No item older than the feed holds: the slice before All reads a page of them, and after a sign-out. */
const NO_OLDER: AppInboxItems = { [INBOX_SCOPE_KIND.TASK]: {} };

/**
 * The account's settled items older than its feed holds, as All read them a
 * page at a time past it (`LIVE_READ.INBOX_OLDER`), as a `select`: by the
 * plan each is on, and on no task by its agent; none before a page is read.
 * Note that they are All's alone: nothing that counts or badges reads them,
 * since an older item may stand unread.
 */
export function selectInboxOlder(state: AppStateSnapshot): AppInboxItems {
  return state[LIVE_READ.INBOX_OLDER].rows ?? NO_OLDER;
}

/**
 * The items `place`'s search found on the service past what the host holds
 * (`LIVE_READ.INBOX_FOUND`), as a `select`'s answer: by the plan each is on,
 * and on no task by its agent; none while the place holds nothing found.
 * Note that nothing that counts or badges reads them either.
 */
export function selectInboxFound(
  state: AppStateSnapshot,
  place: InboxSearchPlace,
): AppInboxItems | undefined {
  return state[LIVE_READ.INBOX_FOUND][place]?.rows?.items;
}

/** Each pair of items beyond the feed laid together, by the older items and then the found, so one pair answers one object while neither moves. */
const besideHeld = new WeakMap<AppInboxItems, WeakMap<AppInboxItems, AppInboxItems>>();

/**
 * The items an Inbox lists past the account's feed: the older items All
 * read (`selectInboxOlder`) and a place's found items (`selectInboxFound`),
 * either where it alone is handed, the very one handed; an item both hold
 * stands as the older items hold it, so a found item All already lists
 * never moves. None where neither is handed. Lay the answer beside the
 * feed's holdings with `inboxHoldingsWithOlder` (or `inboxWithOlder`), which
 * leave out an item the holdings hold themselves. Note that the answer for
 * one pair is one object, so a list grouping it groups again only as one
 * of them moves.
 */
export function inboxBeyondFeed(
  older: AppInboxItems | undefined,
  found: AppInboxItems | undefined,
): AppInboxItems | undefined {
  if (older === undefined || found === undefined) return older ?? found;
  const held = besideHeld.get(older)?.get(found);

  if (held !== undefined) return held;
  // Note that the found items are laid beside the older as the older are beside the feed, so the older copy of an item stands.
  const beside = inboxWithOlder(older, found);

  const byFound = besideHeld.get(older) ?? new WeakMap<AppInboxItems, AppInboxItems>();
  byFound.set(found, beside);
  besideHeld.set(older, byFound);

  return beside;
}

/**
 * What an Inbox lists past the account's feed, as a `select`: the older
 * items All read, where `older` says the Inbox lists them, beside the items
 * `place`'s search found (`inboxBeyondFeed`); none where neither stands.
 * The same object while neither slice moves.
 */
export function selectInboxBeyondFeed(
  state: AppStateSnapshot,
  shown: { readonly older: boolean; readonly place: InboxSearchPlace },
): AppInboxItems | undefined {
  return inboxBeyondFeed(
    shown.older ? state[LIVE_READ.INBOX_OLDER].rows : undefined,
    selectInboxFound(state, shown.place),
  );
}

/**
 * Every item the host holds past the account's feed, as a `select` for a
 * screen that opens one thread by its id: the older items All read, beside
 * the items each place's search found (`inboxBeyondFeed`), so a thread found
 * by a search opens as it is listed, wherever it was found; none where none
 * stands. The same object while none of the slices moves.
 */
export function selectInboxHeldBeyondFeed(state: AppStateSnapshot): AppInboxItems | undefined {
  return Object.values(INBOX_SEARCH_PLACE).reduce(
    (held, place) => inboxBeyondFeed(held, selectInboxFound(state, place)),
    state[LIVE_READ.INBOX_OLDER].rows,
  );
}

/** Items by the task each stands on, and on no task by its agent, as `AppInboxItems` holds them, each item whole or as its row. */
export type InboxItemsOf<Item> = {
  readonly [INBOX_SCOPE_KIND.TASK]: Readonly<Record<string, readonly Item[]>>;
  readonly agents?: Readonly<Record<string, readonly Item[]>>;
};

/** An item as a holder's list orders it: whole, or as its row. */
type OrderedItem = Pick<InboxItem, "id" | "status" | "updatedAt">;

/** Each slice of older items' items by their ids, made once a slice. */
const olderById = new WeakMap<AppInboxItems, ReadonlyMap<string, InboxItem>>();

/**
 * The whole item `id` names among the older items All read past the feed
 * (`selectInboxOlder`), threads and all; none where none is read. Note that
 * the phone keeps no message of an older item, so a thread it opens or a
 * search it reads takes the item's words from here.
 */
export function inboxOlderItem(
  older: AppInboxItems | undefined,
  id: string,
): InboxItem | undefined {
  if (older === undefined) return undefined;
  let byId = olderById.get(older);

  if (byId === undefined) {
    const lists = [
      ...Object.values(older[INBOX_SCOPE_KIND.TASK]),
      ...Object.values(older.agents ?? {}),
    ];

    byId = new Map(lists.flatMap((items) => items.map((item) => [item.id, item] as const)));
    olderById.set(older, byId);
  }

  return byId.get(id);
}

/** Whether `older` holds no item on any holder, as before All reads a page. */
function holdsNone<Item>(older: InboxItemsOf<Item>): boolean {
  return (
    Object.keys(older[INBOX_SCOPE_KIND.TASK]).length === 0 &&
    Object.keys(older.agents ?? {}).length === 0
  );
}

/** Every id `lists` hold, of every holder. */
function idsIn(lists: Iterable<readonly OrderedItem[]>): ReadonlySet<string> {
  const ids = new Set<string>();

  for (const items of lists) for (const item of items) ids.add(item.id);

  return ids;
}

/**
 * Each holder's list of `live` with the items `older` puts on it that no
 * list of the live ones holds (`liveIds`), in the order a holder's list
 * draws them; a holder only older items stand on holds those alone, and
 * every other list is the very one `live` holds.
 */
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

/**
 * The feed's items as an Inbox listing every item lists them: each plan's
 * and each agent's on no task with the older items All read past the feed
 * (`selectInboxOlder`) beside its own, an item any of the feed's lists holds
 * the feed's alone wherever its older copy stands, so a write that moved it
 * back into the feed draws it once, as the feed holds it. The very `live`
 * where no older item stands past it.
 */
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

/**
 * The holdings an Inbox listing every item groups (`inboxGroupsIn`): those
 * of `live`, each task's and each agent's items with the older ones All read
 * past the feed beside them (`inboxWithOlder`), an item any live list holds
 * the live list's alone; and the tasks only older items stand on after the
 * live holdings' own, the one whose item changed latest first. Both the
 * document's holdings and those the phone reads from its kept rows
 * (`inbox-rows.ts`'s `inboxHoldingsOfRows`) are laid over so, each with
 * the older items as its own items stand, whole or as their rows. Note that
 * only All lists what this adds, and nothing counts it.
 */
export function inboxHoldingsWithOlder<Item extends InboxFields & OrderedItem = InboxItem>(
  live: InboxHoldings<Item>,
  older: InboxItemsOf<Item>,
): InboxHoldings<Item> {
  if (holdsNone(older)) return live;
  const liveIds = idsIn([...live.read.values(), ...Object.values(live.agents)]);
  const read = listsWithOlder(live.read, older[INBOX_SCOPE_KIND.TASK], liveIds);
  const agents = listsWithOlder(new Map(Object.entries(live.agents)), older.agents, liveIds);
  const named = new Set(live.tasks.map(({ taskId }) => taskId));

  // Note that only a task the older items stand on is added, since the live holdings leave out a task they hold items of only where they mean to.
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

/** Each listed agent as an Inbox names it, kept while its row stands, so its holder, and every group made of it, is the one made last (`agentHolder`). */
const namedAgents = new WeakMap<ListedAgent, InboxHolderAgent>();

/** An agent on no task as an Inbox names it, as the panel's Inbox does (`use-taskless-inbox-groups.ts`): by its name, wearing a Manager's face where it has one. */
function holderAgentOf(agent: ListedAgent): InboxHolderAgent {
  const kept = namedAgents.get(agent);

  if (kept !== undefined) return kept;

  const named: InboxHolderAgent = {
    id: agent.id,
    name: agentName(agent),
    model: agent.model,
    workspaceId: agent.workspaceId,
    repository: agent.repository,
    ...(agent.face === undefined ? undefined : { face: agent.face }),
  };

  namedAgents.set(agent, named);

  return named;
}

/**
 * Every agent on no task holding items in `workspaceId`, or in any while
 * none is named, each with its items, under the agent as `listedAgents`
 * names it. An agent the list holds none of yet groups nothing, as a task
 * not listed yet groups nothing.
 */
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

/**
 * Every holder of Inbox items in one workspace as the window's Inbox groups
 * them (`@repo/features/inbox-list-model`'s `inboxGroups`): each task of the
 * workspace the host says holds items (`holdings`) that `listed`, the task
 * list as the window's collections hold it, holds, with every item of
 * theirs the account's feed holds, settled ones too, so a scope of the list
 * model reads them as the panel's Inbox, which lists the chosen workspace's
 * alone, does; then each agent on no task holding items, a Manager's
 * threads, under the agent as `listedAgents`, the list's agents, names it,
 * as the panel's Inbox lists them (`use-taskless-inbox-groups.ts`). No
 * workspace named groups every workspace's. A task the list holds none of
 * yet, while it is still read or drawn, is grouped under as the phone kept
 * it (`keptHolders`), so a launch draws its kept Inbox before the whole list.
 * Each group holds its whole items, which the client reads as the list's
 * rows (`inboxRowGroups`) once it has drawn its own sends on them.
 */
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

/** The signed-in account's id, whose own open items alone need them, as `inboxList` reads its reader; none while nobody is signed in. */
export function selectInboxReader(state: AppState): string | undefined {
  return state.account.status === ACCOUNT_STATUS.SIGNED_IN ? state.account.id : undefined;
}

/** Where the account's feed of Inbox threads stands: still on its first read, refused, or answered. */
export const INBOX_FEED = {
  READING: "reading",
  FAILED: "failed",
  ANSWERED: "answered",
} as const;

export type InboxFeed = (typeof INBOX_FEED)[keyof typeof INBOX_FEED];

/**
 * Where the account's feed of every Inbox thread stands, as a `select`: on
 * its first read until it answers, which an Inbox says rather than standing
 * empty, refused where that read failed, and answered once it holds rows,
 * a later failure leaving the rows it held standing. Note that rows held
 * while the task list is still being read or drawn read as the first read
 * still, since the Inbox groups its threads under the list's tasks
 * (`inboxGroupsIn`), and would stand empty until the list is drawn, unless
 * the tasks the phone kept beside them hold every one they stand on.
 */
export function selectInboxFeed(state: AppStateSnapshot): InboxFeed {
  const feed = state[LIVE_READ.INBOX_ITEMS];

  if (feed.rows !== undefined) {
    return taskListPending(state.tasks.listStatus) && !keptHoldersHoldAll(feed)
      ? INBOX_FEED.READING
      : INBOX_FEED.ANSWERED;
  }

  return feed.failed === true ? INBOX_FEED.FAILED : INBOX_FEED.READING;
}

/**
 * Where the account's Inbox read stands as a list draws it (`heldRead`), as
 * a `select`: its rows kept from an earlier session or live, or never read,
 * failed where its first read failed; never failed while it holds rows.
 * Note that rows the service answered read as never read while the task
 * list is still read and no task kept beside them holds them all
 * (`keptHoldersHoldAll`), as on a device's first sign-in, since a list
 * groups its threads under the list's tasks and would stand falsely empty
 * until the list is drawn; rows the device kept draw at once.
 */
export function selectInboxStanding(state: AppStateSnapshot): HeldStanding {
  const feed = state[LIVE_READ.INBOX_ITEMS];
  const { standing } = heldRead(feed);

  return standing === HELD_STANDING.LIVE &&
    taskListPending(state.tasks.listStatus) &&
    !keptHoldersHoldAll(feed)
    ? HELD_STANDING.NEVER
    : standing;
}

/** Whether the tasks kept beside the feed's rows hold every task one of them stands on, so the Inbox groups them all before the task list is drawn. */
function keptHoldersHoldAll(feed: AppStateSnapshot[typeof LIVE_READ.INBOX_ITEMS]): boolean {
  const kept = new Set((feed.keptHolders ?? NO_KEPT_HOLDERS).map((task) => task.id));
  const rows = feed.rows?.[INBOX_SCOPE_KIND.TASK] ?? {};

  return (
    kept.size > 0 &&
    Object.entries(rows).every(([taskId, items]) => items.length === 0 || kept.has(taskId))
  );
}

/**
 * Whether the account's feed holds a thread on any task, or on no task
 * under its agent, a Manager's: true for one the feed read before the task
 * list that holds its task or lists its agent, which `inboxGroups` cannot
 * group until that list is read (`selectTaskListStatus`).
 */
export function inboxFeedHolds(state: AppStateSnapshot, itemId: string | undefined): boolean {
  const rows = state[LIVE_READ.INBOX_ITEMS].rows;

  if (rows === undefined || itemId === undefined) return false;

  return [...Object.values(rows[INBOX_SCOPE_KIND.TASK]), ...Object.values(rows.agents ?? {})].some(
    (items) => items.some((item) => item.id === itemId),
  );
}

/** What a workspace's choices are read from: its entry on the account's list. */
interface ChoosingWorkspace {
  readonly id: string;
  readonly experiments?: readonly { readonly experiment: string; readonly on: boolean }[];
}

/** The choices of the workspace `workspaceId` names among `workspaces`; every one off where none is named or listed. */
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

/** Whether the workspace `workspaceId` names has `experiment` on, as main's document lists it now; for a callback that cannot wait a render. */
export function workspaceExperimentOnIn(
  state: AppStateSnapshot | undefined,
  workspaceId: string | undefined,
  experiment: WorkspaceExperiment,
): boolean {
  const workspaces = state?.tasks.workspaces ?? [];

  return experimentOn(workspaceExperimentChoices(workspaces, workspaceId), experiment);
}

/** Whether the workspace `workspaceId` names has `experiment` on, as a `select`: off while it names none, or a workspace not yet read. */
export function selectWorkspaceExperiment(
  workspaceId: string | undefined,
  experiment: WorkspaceExperiment,
): (state: AppStateSnapshot) => boolean {
  return (state) => workspaceExperimentOnIn(state, workspaceId, experiment);
}

/**
 * Whether any workspace the account is in has `experiment` on, as a
 * `select`: for what is the member's own rather than a workspace's, as a
 * Gemini API key is, offered where any of its workspaces may run it.
 */
export function selectExperimentInAnyWorkspace(
  experiment: WorkspaceExperiment,
): (state: AppStateSnapshot) => boolean {
  return (state) =>
    state.tasks.workspaces.some((workspace) =>
      experimentOn(workspaceExperimentChoicesFrom(workspace.experiments), experiment),
    );
}

/** One agent as the task list follows it. */
export type FollowedAgent = ListedAgent;

/** One transcript as the host holds it, the agent's own or its worker's by the call that started it, as a `select`; none where no window holds it. */
export function selectTranscript(
  transcript: AgentTranscriptKey,
): (state: AppStateSnapshot) => AppHostRead<AppTranscript> | undefined {
  return (state) =>
    state[LIVE_READ.TRANSCRIPT][transcript.agentId]?.[transcript.callId ?? OWN_TRANSCRIPT];
}

/** The member's messages the service refused, in every agent's own transcript the host holds, as the windows mark them. */
function refusedSends(state: AppStateSnapshot): readonly SendingMessage[] {
  return Object.values(state[LIVE_READ.TRANSCRIPT]).flatMap(
    (held) =>
      held[OWN_TRANSCRIPT]?.rows?.sending?.filter((message) => message.refused !== undefined) ?? [],
  );
}

/** The agents holding a message the service refused, by their ids, in the order the host holds them. */
export function selectRefusedAgents(state: AppStateSnapshot): readonly string[] {
  return Object.entries(state[LIVE_READ.TRANSCRIPT]).flatMap(([agentId, held]) =>
    held[OWN_TRANSCRIPT]?.rows?.sending?.some((message) => message.refused !== undefined) === true
      ? [agentId]
      : [],
  );
}

/** Whether a message to one of a task's agents stands refused, which its row marks, as a `select`. */
export function selectTaskSendRefused(taskId: string): (state: AppStateSnapshot) => boolean {
  return (state) => refusedSends(state).some((message) => message.taskId === taskId);
}

/** One task's description history as the host follows it (`ACT_KIND.TASKS_HISTORY_FOLLOW`): its newest page, then each older page read, as a `select`; none before it is read. */
export function selectTaskHistory(
  taskId: string,
): (state: AppStateSnapshot) => AppHistories[string] | undefined {
  return (state) => state[LIVE_READ.HISTORY][taskId];
}

/** One Manager's chat as the host follows it (`ACT_KIND.AGENTS_MANAGER_CHAT_FOLLOW`): its newest page, then each older page read, newest first, as a `select`; none before it is read. */
export function selectManagerChat(
  agentId: string,
): (state: AppStateSnapshot) => AppHostRead<AppManagerChat> | undefined {
  return (state) => state[LIVE_READ.MANAGER_CHAT][agentId];
}

/** The models the account may start an agent on, and the devices that may run one, as the host holds their read (`ACT_KIND.AGENTS_MODELS_FOLLOW`); none before it is read or while no one is signed in. */
export function selectModels(state: AppStateSnapshot): AppHostRead<ModelsAnswer> | undefined {
  const accountId = signedInAccountId(state.account);

  return accountId === undefined ? undefined : state[LIVE_READ.MODELS][accountId];
}

/** Where every one of the signed-in account's integrations stands, as the host holds its read (`ACT_KIND.INTEGRATIONS_FOLLOW`), as a `select`; none before it is read. */
export function selectIntegrations(
  state: AppStateSnapshot,
): AppHostRead<IntegrationStatusesAnswer> | undefined {
  const accountId = signedInAccountId(state.account);

  return accountId === undefined ? undefined : state[LIVE_READ.INTEGRATIONS][accountId];
}

/** The automations the host holds for one workspace, newest made first, with every switch turned and run started drawn over them (`ACT_KIND.AUTOMATIONS_FOLLOW`), as a `select`; none before they are read. */
export function selectWorkspaceAutomations(
  workspaceId: string,
): (state: AppStateSnapshot) => AppStateSnapshot[typeof LIVE_READ.AUTOMATIONS][string] | undefined {
  return (state) => state[LIVE_READ.AUTOMATIONS][workspaceId];
}

/** The runs the host holds for one automation, newest fired first (`ACT_KIND.AUTOMATIONS_FOLLOW`), as a `select`; none before they are read. */
export function selectAutomationRuns(
  automationId: string,
): (
  state: AppStateSnapshot,
) => AppStateSnapshot[typeof LIVE_READ.AUTOMATION_RUNS][string] | undefined {
  return (state) => state[LIVE_READ.AUTOMATION_RUNS][automationId];
}

/** Every run of one workspace's automations the host holds, newest fired first (`ACT_KIND.AUTOMATIONS_FOLLOW`), as a `select`; none before they are read. */
export function selectWorkspaceRuns(
  workspaceId: string,
): (
  state: AppStateSnapshot,
) => AppStateSnapshot[typeof LIVE_READ.AUTOMATION_WORKSPACE_RUNS][string] | undefined {
  return (state) => state[LIVE_READ.AUTOMATION_WORKSPACE_RUNS][workspaceId];
}

/** The memories the host holds for one workspace, or for one Manager in it where `managerId` names one, with every save and delete drawn over them (`ACT_KIND.MEMORIES_FOLLOW`), as a `select`; none before they are read. */
export function selectWorkspaceMemories(
  workspaceId: string,
  managerId?: string,
): (state: AppStateSnapshot) => AppMemories[string][string] | undefined {
  return (state) => state[LIVE_READ.MEMORIES][workspaceId]?.[memoriesHolder(managerId)];
}

/** Whether the reader pinned the agent, as the task list follows their pins, as a `select`. */
export function selectAgentPinned(agentId: string): (state: AppStateSnapshot) => boolean {
  return (state) => (state.tasks.taskAgentPins ?? []).some((pin) => pin.agentId === agentId);
}

/**
 * The model and effort an agent starts on where its Start names none, as the
 * panel's model chip reads it: the account's stored default, else the
 * catalog's fallback once the models are read; none before either is read.
 */
export function selectAgentDefault(state: AppStateSnapshot): ModelChoice | undefined {
  const accountId = signedInAccountId(state.account);

  if (accountId === undefined) return undefined;
  const stored = state[LIVE_READ.ACCOUNT_PREFERENCES][accountId]?.rows?.agent;

  return agentDefaultOf(stored, state[LIVE_READ.MODELS][accountId] ?? {});
}

/** Where the account's last Start chose to run an agent, which New task's Runs on starts on (`runs-on-pick.ts`), as a `select`; none before the preferences are read, or where no Start named a place. */
export function selectRunsOnPick(state: AppStateSnapshot): TaskRunsOnRequest | undefined {
  const accountId = signedInAccountId(state.account);

  return accountId === undefined
    ? undefined
    : state[LIVE_READ.ACCOUNT_PREFERENCES][accountId]?.rows?.runsOn;
}

/** The repositories a workspace's GitHub reaches, or every workspace's under `EVERY_WORKSPACE`, as the host holds their read (`ACT_KIND.TASKS_REPOSITORIES_FOLLOW`), as a `select`; none before it is read. */
export function selectRepositoryList(
  scope: string,
): (state: AppStateSnapshot) => AppHostRead<GitHubRepositoriesAnswer> | undefined {
  return (state) => state[LIVE_READ.REPOSITORY_LISTS][scope];
}

/** What a read of an answer view holds once it landed; none while it is on its way or failed. */
export function landedAnswer<Answer extends object>(
  read: AppHostRead<Answer> | undefined,
): Exclude<Answer, { failure: unknown }> | undefined {
  const rows = read?.rows;

  if (rows === undefined || "failure" in rows) return undefined;

  // SAFETY: an answer view is its answer or a failure, and the failure was ruled out above.
  return rows as Exclude<Answer, { failure: unknown }>;
}

/** Whether a read of an answer view failed before any answer landed, which its place says rather than reading on for good. */
export function answerFailed(read: AppHostRead<object> | undefined): boolean {
  return read?.failed === true || (read?.rows !== undefined && "failure" in read.rows);
}
