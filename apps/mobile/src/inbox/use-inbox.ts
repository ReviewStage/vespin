import {
  AGENT_CALL_FAILURE,
  type AgentCallFailure,
  INBOX_SCOPE_KIND,
} from "@repo/features/agent-view";
import { sizeLabel } from "@repo/features/attachment-model";
import type { ImageDimensions } from "@repo/features/image-signature";
import { type InboxFields, type InboxRow, inboxThreadOfRow } from "@repo/features/inbox-digest";
import {
  agentInboxGroups,
  INBOX_MEDIA,
  INBOX_SHOW,
  type InboxAnyHolder,
  type InboxCounts,
  type InboxGroup,
  type InboxListed,
  type InboxMessageMedia,
  type InboxPinnedRun,
  type InboxRun,
  type InboxShow,
  type InboxWhose,
  inboxAtNow,
  inboxCounts,
  inboxGroup,
  inboxKeptSearchWordsOf,
  inboxList,
  inboxPinnedRuns,
  inboxSearchWordsOf,
  inboxShownItems,
  isUnread,
  MINE,
  settledOnRead,
  taskHolder,
} from "@repo/features/inbox-list-model";
import { INBOX_SEARCH_PLACE, type InboxSearchPlace } from "@repo/features/inbox-service-search";
import {
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import {
  acknowledgedNote,
  closedNote,
  markedNote,
  NOT_ACKNOWLEDGED,
  NOT_RESOLVED,
  REMIND_REFUSED,
} from "@repo/features/inbox-write-words";
import type { InboxHeldFile } from "@repo/features/inbox-writes";
import { LIVE_READ } from "@repo/features/live-wire";
import { formatBytes } from "@repo/features/number-format";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { searchTokens } from "@repo/features/search-tokens";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems, AppStateSnapshot } from "@repo/host/app-state";
import {
  answerKeeper,
  INBOX_FEED,
  type InboxFeed,
  inboxFeedHolds,
  inboxOlderItem,
  selectInboxBeyondFeed,
  selectInboxFeed,
  selectInboxHeldBeyondFeed,
  selectInboxHoldings,
  selectInboxOlder,
  selectInboxReader,
  selectTaskListStatus,
  selectWorkspaceExperiment,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import type { HeldStanding } from "@repo/host/held-read";
import { INBOX_ATTENTION, INBOX_REACH, INBOX_WHOLE, type InboxReach } from "@repo/host/inbox-rows";
import {
  HOME_READ,
  type HomeRead,
  threadLookedFor,
  threadStanding,
} from "@repo/host/inbox-thread-standing";
import { EXPERIMENT } from "@repo/settings";
import { BUZZ, heldValue, type PictureRef, useHeldValue } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cachedFile, cachedPicture, cachedPlayed } from "../cached-media.js";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { dismissThreadNotifications } from "../notification-task.js";
import { serviceFile } from "../service-file.js";
import { useTaskRow } from "../tasks/task-windows.js";
import { useOwnersPictures } from "../use-pictures.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";
import {
  useInboxGroupsRead,
  useInboxThreadRowRead,
  useInboxWaiting,
  useInboxWholeGroupsIn,
} from "./inbox-groups.js";
import { useSearchedWords, useThreadMessages } from "./inbox-rows.js";
import { useInboxShown } from "./inbox-shown.js";
import { useInboxStanding } from "./inbox-standing.js";
import { useInboxRunFolds } from "./inbox-view-choices.js";
import { type InboxOlderPages, useInboxOlderPages } from "./use-inbox-older-pages.js";
import { useInboxServiceSearch } from "./use-inbox-service-search.js";
import {
  refusedWords,
  SETTLE,
  type SettledThread,
  useSendsDrawn,
  useSendsDrawnOnRows,
  useSettleUndo,
} from "./use-thread-answer.js";

const INBOX_MEDIA_PREFIX = "inbox";

const NOTHING_READ: ThreadMediaRead = {
  sources: new Map(),
  sizes: new Map(),
  pictureSizes: new Map(),
};

const CLOSE_WENT = {
  TAKEN: "taken",
  UNTAKEN: "untaken",
  UNREACHED: "unreached",
} as const;

type UseChosenInboxResult = {
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly listed: readonly InboxGroup<InboxAnyHolder>[];
  readonly whole: readonly InboxGroup<InboxAnyHolder, InboxItem>[];
  readonly read: boolean;
  readonly chosen: Workspace | undefined;
  readonly workspaces: number;
};

export function useChosenInbox(
  reach: InboxReach = INBOX_ATTENTION,
  place?: InboxSearchPlace | undefined,
): UseChosenInboxResult {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  const {
    groups: read,
    listed: readListed,
    read: answered,
  } = useInboxGroupsRead(chosen?.id, reach, place);

  const listed = useSendsDrawnOnRows(readListed);
  const groups = useMemo(() => countedOf(read, readListed, listed), [read, readListed, listed]);
  const whole = useSendsDrawn(useInboxWholeGroupsIn(chosen?.id, reach));

  return { groups, listed, whole, read: answered, chosen, workspaces: workspaces.length };
}

function countedOf(
  counted: readonly InboxGroup<InboxAnyHolder>[],
  listed: readonly InboxGroup<InboxAnyHolder>[],
  drawn: readonly InboxGroup<InboxAnyHolder>[],
): readonly InboxGroup<InboxAnyHolder>[] {
  if (counted === listed) return drawn;
  const ids = new Set(counted.flatMap(({ items }) => items.map(({ id }) => id)));

  return drawn.flatMap((group) => {
    const items = group.items.filter(({ id }) => ids.has(id));

    if (items.length === 0) return [];

    return items.length === group.items.length ? [group] : [{ ...group, items }];
  });
}

export interface InboxListing {
  readonly listed: readonly InboxListed<InboxAnyHolder>[];
  readonly shown: readonly InboxListed<InboxAnyHolder>[];
  readonly runs: readonly InboxPinnedRun<InboxAnyHolder>[] | undefined;
  readonly held: HeldStanding;
  readonly counts: InboxCounts;
  readonly readerId: string | undefined;
  readonly wordsOf: (row: InboxRow) => readonly string[];
  readonly olderPages: InboxOlderPages | undefined;
  readonly searching: boolean;
}

function selectInboxHeldPastFeed(state: AppStateSnapshot): AppInboxItems {
  return selectInboxHeldBeyondFeed(state) ?? selectInboxOlder(state);
}

const NO_FOLDS: ReadonlySet<InboxRun> = new Set();

/** Whether any item the kept older rows hold stands among `drawn`, the list's items the screen displays. */
function holdsDrawn(
  older: AppInboxItems | undefined,
  drawn: readonly { readonly item: { readonly id: string } }[],
): boolean {
  if (older === undefined) return false;
  const ids = new Set(drawn.map(({ item }) => item.id));

  const lists = [
    ...Object.values(older[INBOX_SCOPE_KIND.TASK]),
    ...Object.values(older.agents ?? {}),
  ];

  return lists.some((items) => items.some(({ id }) => ids.has(id)));
}

export function useInboxListing(view: {
  readonly show: InboxShow;
  readonly search: string;
  readonly chosen?: string | undefined;
  readonly pinnedFirst?: boolean | undefined;
  readonly whose?: InboxWhose | undefined;
  readonly agent?: string | undefined;
  readonly readsOlder?: boolean | undefined;
  readonly searchPlace?: InboxSearchPlace | undefined;
}): InboxListing {
  const reach = useMemo(
    (): InboxReach =>
      view.agent !== undefined
        ? { kind: INBOX_REACH.AGENT, agentId: view.agent }
        : view.show === INBOX_SHOW.ALL
          ? INBOX_WHOLE
          : view.chosen === undefined
            ? INBOX_ATTENTION
            : { kind: INBOX_REACH.ATTENTION, thread: view.chosen },
    [view.agent, view.show, view.chosen],
  );

  const service = useInboxServiceSearch(
    view.searchPlace ?? INBOX_SEARCH_PLACE.INBOX,
    view.search,
    view.searchPlace !== undefined && view.show === INBOX_SHOW.ALL,
  );

  const place = service.asks ? view.searchPlace : undefined;

  const {
    groups: reached,
    listed: reachedListed,
    whole,
    read,
    chosen: chosenWorkspace,
  } = useChosenInbox(reach, place);

  const { agent } = view;

  const groups = useMemo(
    () => (agent === undefined ? reached : agentInboxGroups(reached, agent)),
    [reached, agent],
  );

  const listedGroups = useMemo(
    () =>
      reachedListed === reached
        ? groups
        : agent === undefined
          ? reachedListed
          : agentInboxGroups(reachedListed, agent),
    [reachedListed, reached, groups, agent],
  );

  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const listsOlder = view.show === INBOX_SHOW.ALL && view.readsOlder === true;

  const held = useInboxStanding(read);
  const { show, search, chosen, pinnedFirst = false, whose = MINE } = view;
  const tokens = useMemo(() => searchTokens(search), [search]);
  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });
  const stored = told?.stored === true;
  const searched = useSearchedWords(stored ? tokens : NO_TOKENS);

  const beyondShown = useCallback(
    (state: AppStateSnapshot) =>
      place === undefined
        ? selectInboxOlder(state)
        : (selectInboxBeyondFeed(state, { older: true, place }) ?? selectInboxOlder(state)),
    [place],
  );

  const { data: beyond } = useQuery({ ...appStateQuery, select: beyondShown });

  const wordsOf = useMemo(() => {
    const beyondItem = (itemId: string) => inboxOlderItem(beyond, itemId);

    if (stored) return inboxKeptSearchWordsOf(searched, beyondItem);
    const byId = new Map(whole.flatMap(({ items }) => items.map((item) => [item.id, item])));

    return inboxSearchWordsOf((itemId) => byId.get(itemId) ?? beyondItem(itemId));
  }, [stored, searched, whole, beyond]);

  const folds = useInboxRunFolds();
  const folded = pinnedFirst ? folds.folded : NO_FOLDS;
  const [keep] = useState(answerKeeper<InboxListing>);

  const { standing, list } = useMemo(() => {
    const now = Date.now();
    const standing = inboxAtNow(groups, now);
    const listedStanding = listedGroups === groups ? standing : inboxAtNow(listedGroups, now);

    const list = inboxList(listedStanding, {
      show,
      chosen,
      readerId,
      whose,
      search: { tokens, wordsOf },
      pinnedFirst,
      folded,
    });

    return { standing, list };
  }, [groups, listedGroups, wordsOf, readerId, show, search, chosen, pinnedFirst, whose, folded]);

  // Note that the row stays until an older item the list displays stands: rows kept for another workspace, rows with Instant surfaces off here, and rows in a folded run hide nothing.
  const { data: instantHere = false } = useQuery({
    ...appStateQuery,
    select: selectWorkspaceExperiment(chosenWorkspace?.id, EXPERIMENT.INSTANT_SURFACES),
  });

  const { data: olderHeld } = useQuery({ ...appStateQuery, select: selectInboxOlder });

  const keptOlder = useMemo(() => {
    // Note that sections draw only their unfolded runs, and the flat list draws every item where no section stands.
    const runs = inboxPinnedRuns(list);
    const displayed = runs === undefined ? list.items : runs.flatMap((run) => run.items);

    return instantHere && holdsDrawn(olderHeld, displayed);
  }, [instantHere, olderHeld, list]);

  const olderPaging = useInboxOlderPages(readerId, listsOlder && read, keptOlder);
  const olderPages = listsOlder ? olderPaging : undefined;

  const listing = useMemo(
    () =>
      keep({
        listed: list.items,
        shown: inboxShownItems(list, chosen),
        runs: inboxPinnedRuns(list),
        held,
        counts: inboxCounts(standing, readerId, whose),
        readerId,
        wordsOf,
        olderPages,
        searching: service.searching,
      }),
    [keep, list, standing, chosen, held, readerId, whose, wordsOf, olderPages, service.searching],
  );

  const olderDrawn = olderPages?.onDrawn;
  const drawsOlder = listing.listed.length > 0 || tokens.length > 0;

  useEffect(() => {
    olderDrawn?.(drawsOlder);
  }, [olderDrawn, drawsOlder]);

  return listing;
}

export interface InboxThreadHeld {
  readonly holder: InboxAnyHolder;
  readonly item: InboxItem;
  readonly reading?: true;
}

export interface FrontSteps {
  readonly previous?: string | undefined;
  readonly next?: string | undefined;
  readonly go: (id: string) => void;
}

const NO_STEPS: FrontSteps = { go: () => undefined };

interface StoodSteps {
  readonly owner: symbol | undefined;
  readonly steps: FrontSteps;
}

const frontSteps = heldValue<StoodSteps>({ owner: undefined, steps: NO_STEPS });

function standFrontSteps(owner: symbol, steps: FrontSteps | undefined): void {
  if (steps === undefined && frontSteps.read().owner !== owner) return;
  frontSteps.set(steps === undefined ? { owner: undefined, steps: NO_STEPS } : { owner, steps });
}

export function useStandFrontSteps(
  steps: { readonly previous?: string | undefined; readonly next?: string | undefined },
  go: (id: string) => void,
  shown: boolean,
): void {
  const [owner] = useState(() => Symbol("front steps"));
  const latestGo = useRef(go);
  useEffect(() => {
    latestGo.current = go;
  });

  const { previous, next } = steps;
  useEffect(() => {
    if (!shown) return;
    standFrontSteps(owner, { previous, next, go: (id) => latestGo.current(id) });

    return () => standFrontSteps(owner, undefined);
  }, [owner, shown, previous, next]);
}

export function useFrontSteps(): FrontSteps {
  return useHeldValue(frontSteps, (stood) => stood.steps);
}

export function useInboxBadge(): number {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);
  const waiting = useInboxWaiting(chosen?.id).total;

  return useInboxShown() ? waiting : 0;
}

type UseInboxThreadResult = {
  readonly listed: InboxThreadHeld | undefined;
  readonly readerId: string | undefined;
  readonly feed: InboxFeed;
  readonly retry: () => void;
};

export function useInboxThread(id: string | undefined): UseInboxThreadResult {
  const acts = useHostActs();

  const reach = useMemo(
    (): InboxReach =>
      id === undefined ? INBOX_ATTENTION : { kind: INBOX_REACH.THREAD, thread: id },
    [id],
  );

  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });
  const { data: older } = useQuery({ ...appStateQuery, select: selectInboxHeldPastFeed });
  const own = useInboxGroupsRead(undefined, reach);
  const keyed = useInboxThreadRowRead(id, reach);

  const keyedHolds = useMemo(() => listsThread(keyed.listed, id), [keyed.listed, id]);
  const ownHolds = useMemo(() => listsThread(own.listed, id), [own.listed, id]);
  const read = !ownHolds && keyedHolds ? keyed : own;
  const wholeRead = useInboxWholeGroupsIn(undefined, reach);
  const messages = useThreadMessages(id);
  const stored = told?.stored === true;
  const olderWhole = id === undefined ? undefined : inboxOlderItem(older, id);

  const threaded = useMemo(() => {
    if (!stored) return wholeRead;

    if (id === undefined) return NO_HOME_GROUPS;
    const fed = read.groups.some((each) => each.items.some((item) => item.id === id));

    return read.listed.flatMap((group) => {
      const row = group.items.find((item) => item.id === id);

      if (row === undefined) return [];

      if (!fed && olderWhole !== undefined) return [{ holder: group.holder, items: [olderWhole] }];

      return [{ holder: group.holder, items: [wholeOf(row, messages ?? NO_MESSAGES)] }];
    });
  }, [stored, wholeRead, read.listed, read.groups, messages, id, olderWhole]);

  const sent = useSendsDrawn(threaded);

  const digest = useMemo(
    () =>
      !stored || messages !== undefined
        ? undefined
        : read.listed.flatMap((group) => group.items).find((item) => item.id === id)?.digest,
    [stored, messages, read.listed, id],
  );

  const groups = useMemo(
    () =>
      digest === undefined
        ? sent
        : sent.map((group) => ({
            ...group,
            items: group.items.map((item) =>
              item.id === id ? { ...item, thread: inboxThreadOfRow(digest, item.thread) } : item,
            ),
          })),
    [sent, digest, id],
  );

  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  const { data: answered = INBOX_FEED.READING } = useQuery({
    ...appStateQuery,
    select: selectInboxFeed,
  });

  const holds = useCallback((state: AppStateSnapshot) => inboxFeedHolds(state, id), [id]);
  const { data: held = false } = useQuery({ ...appStateQuery, select: holds });

  const { data: tasksRead = TASKS_READ.IDLE } = useQuery({
    ...appStateQuery,
    select: selectTaskListStatus,
  });

  const inFeed = useMemo(() => listedIn(groups, id), [groups, id]);

  const reads = {
    feed: answered,
    rowsRead: own.read,
    held,
    tasks: tasksRead,
    inFeed: inFeed !== undefined,
  };

  const lookedFor = id !== undefined && threadLookedFor(reads);

  const { home, again } = useItemHome(id, lookedFor);
  const found = home === undefined || Predicate.isString(home) ? undefined : home;
  const homed = useHomeGroups(found?.taskId ?? undefined);
  const outside = useSendsDrawn(homed.groups);
  const shown = inFeed ?? (lookedFor ? listedIn(outside, id) : undefined);

  const listed = useMemo(
    () =>
      shown !== undefined &&
      shown === inFeed &&
      stored &&
      messages === undefined &&
      shown.item !== olderWhole
        ? { ...shown, reading: true as const }
        : shown,
    [shown, inFeed, stored, messages, olderWhole],
  );

  const feed = threadStanding(reads, {
    drawn: listed !== undefined,
    home,
    homeInbox: homed.read,
  });

  const retry = () => {
    if (lookedFor && home === HOME_READ.FAILED) again();
    else if (lookedFor && homed.read === INBOX_FEED.FAILED) homed.again();
    else {
      acts[ACT_KIND.AGENTS_INBOX_ITEMS_RETRY]().catch(refused("Reading the inbox again"));
      acts[ACT_KIND.TASKS_REFRESH]().catch(refused("Reading the task list again"));
    }
  };

  return { listed, readerId, feed, retry };
}

function listsThread(
  groups: readonly { readonly items: readonly { readonly id: string }[] }[],
  id: string | undefined,
): boolean {
  return id !== undefined && groups.some((group) => group.items.some((item) => item.id === id));
}

const NO_TOKENS: readonly string[] = [];

const NO_MESSAGES: readonly InboxMessage[] = [];

function wholeOf(row: InboxRow, thread: readonly InboxMessage[]): InboxItem {
  const { digest: _digest, thread: _none, ...fields } = row;

  return { ...fields, thread };
}

function listedIn(
  groups: readonly {
    readonly holder: InboxListed<InboxAnyHolder>["holder"];
    readonly items: readonly InboxItem[];
  }[],
  id: string | undefined,
): InboxThreadHeld | undefined {
  for (const { holder, items } of groups) {
    const item = items.find((each) => each.id === id);

    if (item !== undefined) return { holder, item };
  }

  return undefined;
}

const ITEM_HOME_KEY = "inbox-item-home";

interface ItemHome {
  readonly home: HomeRead | undefined;
  readonly again: () => void;
}

function useItemHome(id: string | undefined, asked: boolean): ItemHome {
  const acts = useHostActs();

  const { data, refetch, isFetching } = useQuery({
    queryKey: [ITEM_HOME_KEY, id],
    enabled: asked && id !== undefined,
    queryFn: (): Promise<HomeRead> =>
      acts[ACT_KIND.AGENTS_INBOX_ITEM_HOME]({ itemId: id ?? "" }).then(
        (answer) =>
          "failure" in answer
            ? answer.failure === AGENT_CALL_FAILURE.NOT_FOUND
              ? HOME_READ.MISSING
              : HOME_READ.FAILED
            : answer,
        (cause: unknown) => {
          console.error("Where the thread stands was not read.", cause);

          return HOME_READ.FAILED;
        },
      ),
  });

  return {
    home: !asked || (isFetching && data === HOME_READ.FAILED) ? undefined : data,
    again: () =>
      void refetch().catch((cause: unknown) =>
        console.error("Where the thread stands was not read again.", cause),
      ),
  };
}

interface HomeGroups {
  readonly groups: readonly InboxGroup<InboxAnyHolder, InboxItem>[];
  readonly read: InboxFeed;
  readonly again: () => void;
}

const NO_HOME_GROUPS: readonly InboxGroup<InboxAnyHolder, InboxItem>[] = [];

function useHomeGroups(taskId: string | undefined): HomeGroups {
  const acts = useHostActs();
  useLiveFollow(taskId, (id) =>
    acts[ACT_KIND.AGENTS_INBOX_FOLLOW]({ kind: INBOX_SCOPE_KIND.TASK, id }),
  );

  const heldRead = useCallback(
    (state: AppStateSnapshot) =>
      taskId === undefined
        ? undefined
        : state[LIVE_READ.HOLDER_INBOX][INBOX_SCOPE_KIND.TASK][taskId],
    [taskId],
  );

  const { data: read } = useQuery({ ...appStateQuery, select: heldRead });
  const task = useTaskRow(taskId);
  const rows = read?.rows;

  const groups = useMemo(
    () =>
      task === undefined || rows === undefined
        ? NO_HOME_GROUPS
        : [inboxGroup(taskHolder(task), rows)],
    [task, rows],
  );

  const stands =
    read?.failed === true
      ? INBOX_FEED.FAILED
      : rows === undefined
        ? INBOX_FEED.READING
        : INBOX_FEED.ANSWERED;

  return {
    groups,
    read: stands,
    again: () => {
      if (taskId === undefined) return;
      acts[ACT_KIND.AGENTS_INBOX_RETRY]({ kind: INBOX_SCOPE_KIND.TASK, id: taskId }).catch(
        refused("Reading the thread's task inbox again"),
      );
    },
  };
}

function refused(what: string): (cause: unknown) => void {
  return (error) => console.error(`${what} did not go.`, error);
}

const NOD_WENT = { TAKEN: "taken", SETTLED: "settled", CHANGED: "changed" } as const;

type NodWent = (typeof NOD_WENT)[keyof typeof NOD_WENT] | NodUnanswered;

interface NodUnanswered {
  readonly failure: AgentCallFailure;
}

function unanswered(went: NodWent | undefined): went is NodUnanswered {
  return Predicate.isObject(went);
}

export function useInboxActs(): {
  readonly mark: (item: InboxRow, unread: boolean) => void;
  readonly remind: (itemId: string, until: number | null, messageId?: string) => void;
  readonly resolve: (item: InboxFields) => void;
  readonly markAll: (items: readonly InboxRow[]) => void;
  readonly markMany: (items: readonly InboxRow[], unread: boolean) => void;
  readonly readEach: (items: readonly InboxRow[]) => void;
  readonly remindMany: (itemIds: readonly string[], until: number | null) => void;
  readonly resolveMany: (items: readonly InboxFields[]) => void;
  readonly refresh: () => Promise<void>;
  readonly refreshTasks: () => Promise<void>;
} {
  const acts = useHostActs();
  const write = useWrite();
  const settled = useSettleUndo();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  return useMemo(() => {
    const nodRead = (items: readonly InboxRow[]) => {
      const now = Date.now();

      const keyed: readonly SettledThread[] = items.flatMap((item) =>
        settledOnRead(item, readerId, now) ? [{ item, key: randomUUID() }] : [],
      );

      if (keyed.length === 0) return;
      let pending = keyed;
      let taken: readonly SettledThread[] = [];
      let changed = 0;
      let failure: AgentCallFailure | undefined;
      write(
        () =>
          Promise.all(
            pending.map(({ item, key }) =>
              Promise.resolve(
                acts[ACT_KIND.AGENTS_INBOX_ANSWER]({
                  itemId: item.id,
                  revision: item.revision,
                  reply: INBOX_REPLY.ACKNOWLEDGED,
                  clientKey: key,
                }),
              ).then(
                (answer): NodWent =>
                  "failure" in answer
                    ? { failure: answer.failure }
                    : answer.taken
                      ? NOD_WENT.TAKEN
                      : answer.item.status === INBOX_STATUS.OPEN
                        ? NOD_WENT.CHANGED
                        : NOD_WENT.SETTLED,
                (): NodWent => ({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
              ),
            ),
          ).then((answers) => {
            taken = [...taken, ...pending.filter((_, at) => answers[at] === NOD_WENT.TAKEN)];
            changed += answers.filter((answer) => answer === NOD_WENT.CHANGED).length;
            failure = answers.find(unanswered)?.failure;
            pending = pending.filter((_, at) => unanswered(answers[at]));

            return answers;
          }),
        {
          refused: () => {
            if (pending.length === 0 && (changed === 0 || taken.length > 0)) return undefined;

            if (keyed.length === 1) {
              return failure === undefined ? NOT_ACKNOWLEDGED : refusedWords(failure);
            }

            return acknowledgedNote(taken.length, pending.length + changed);
          },
          retry: () => pending.length > 0,
          done: () => {
            if (taken.length === 0) return;
            settled(
              taken,
              SETTLE.ACKNOWLEDGE,
              changed === 0 ? undefined : acknowledgedNote(taken.length, changed),
            );
          },
        },
      );
    };

    const markState = (items: readonly InboxRow[], unread: boolean) => {
      if (items.length === 0) return;
      const itemIds = items.map((item) => item.id);
      let pending = itemIds;
      let marked = 0;
      write(
        () =>
          Promise.all(
            pending.map((itemId) =>
              Promise.resolve(acts[ACT_KIND.AGENTS_INBOX_READ_STATE]({ itemId, unread })).then(
                (answer) => !("failure" in answer),
                () => false,
              ),
            ),
          ).then((landed) => {
            marked += landed.filter(Boolean).length;
            pending = pending.filter((_, at) => landed[at] !== true);

            return pending.length;
          }),
        {
          refused: (left) => (left === 0 ? undefined : markedNote(unread, marked, left)),
          retry: true,
          subject: itemIds.map((id) => ({ kind: WRITE_SUBJECT.THREAD_READ, id })),
          went: BUZZ.SUCCESS,
        },
      );
    };

    const markMany = (items: readonly InboxRow[], unread: boolean) => {
      if (!unread) nodRead(items);
      markState(items, unread);
    };

    return {
      mark: (item, unread) => {
        const itemId = item.id;

        if (!unread) nodRead([item]);
        write(() => acts[ACT_KIND.AGENTS_INBOX_READ_STATE]({ itemId, unread }), {
          refused: (answer) => ("failure" in answer ? markedNote(unread, 0, 1) : undefined),
          retry: true,
          subject: { kind: WRITE_SUBJECT.THREAD_READ, id: itemId },
        });
      },
      remind: (itemId, until, messageId) => {
        const on = until === null ? undefined : messageId;

        write(
          () =>
            acts[ACT_KIND.AGENTS_INBOX_REMIND](
              on === undefined ? { itemId, until } : { itemId, until, messageId: on },
            ),
          {
            refused: (answer) =>
              "failure" in answer
                ? until === null
                  ? REMIND_REFUSED.CLEAR
                  : REMIND_REFUSED.SET
                : undefined,
            retry: true,
            subject: { kind: WRITE_SUBJECT.THREAD_REMINDER, id: itemId },
            went: BUZZ.SUCCESS,
          },
        );
      },
      resolve: (item) => {
        const clientKey = randomUUID();
        const undoable = !item.needsReply;

        const withdraw = undoable
          ? settled([{ item, key: clientKey }], SETTLE.RESOLVE)
          : () => undefined;

        let sends = 0;
        void write(
          () => {
            sends += 1;

            return acts[ACT_KIND.AGENTS_INBOX_CLOSE]({
              itemId: item.id,
              revision: item.revision,
              clientKey,
            });
          },
          {
            refused: (answer) =>
              "failure" in answer
                ? refusedWords(answer.failure)
                : answer.taken
                  ? undefined
                  : NOT_RESOLVED[answer.item.status],
            unanswered: refusedWords(AGENT_CALL_FAILURE.UNANSWERED),
            retry: (answer) => "failure" in answer,
            went: BUZZ.SUCCESS,
            done: () => {
              if (sends > 1 && undoable) settled([{ item, key: clientKey }], SETTLE.RESOLVE);
            },
          },
        ).then((went) => {
          if (!went) withdraw();
        });
      },
      markAll: (items) => {
        nodRead(items);
        const itemIds = items.flatMap((item) => (isUnread(item) ? [item.id] : []));

        if (itemIds.length === 0) return;
        write(() => acts[ACT_KIND.AGENTS_INBOX_READ_ALL]({ itemIds: [...itemIds] }), {
          refused: (answer) =>
            "failure" in answer ? markedNote(false, 0, itemIds.length) : undefined,
          retry: true,
          went: BUZZ.SUCCESS,
        });
      },
      markMany,
      readEach: (items) => {
        nodRead(items);
        markState(items.filter(isUnread), false);
      },
      remindMany: (itemIds, until) => {
        if (itemIds.length === 0) return;
        let pending = itemIds;
        write(
          () =>
            Promise.all(
              pending.map((itemId) =>
                Promise.resolve(acts[ACT_KIND.AGENTS_INBOX_REMIND]({ itemId, until })).then(
                  (answer) => !("failure" in answer),
                  () => false,
                ),
              ),
            ).then((set) => {
              pending = pending.filter((_, at) => set[at] !== true);

              return pending.length;
            }),
          {
            refused: (left) =>
              left === 0 ? undefined : until === null ? REMIND_REFUSED.CLEAR : REMIND_REFUSED.SET,
            retry: true,
            subject: itemIds.map((id) => ({ kind: WRITE_SUBJECT.THREAD_REMINDER, id })),
            went: BUZZ.SUCCESS,
          },
        );
      },
      resolveMany: (items) => {
        const open = items.filter((item) => item.status === INBOX_STATUS.OPEN);

        if (open.length === 0) return;
        const keyed: readonly SettledThread[] = open.map((item) => ({ item, key: randomUUID() }));
        let pending = keyed;
        let taken: readonly SettledThread[] = [];
        write(
          () =>
            Promise.all(
              pending.map(({ item, key }) =>
                Promise.resolve(
                  acts[ACT_KIND.AGENTS_INBOX_CLOSE]({
                    itemId: item.id,
                    revision: item.revision,
                    clientKey: key,
                  }),
                ).then(
                  (answer) =>
                    "failure" in answer
                      ? CLOSE_WENT.UNREACHED
                      : answer.taken
                        ? CLOSE_WENT.TAKEN
                        : CLOSE_WENT.UNTAKEN,
                  () => CLOSE_WENT.UNREACHED,
                ),
              ),
            ).then((went) => {
              taken = [...taken, ...pending.filter((_, at) => went[at] === CLOSE_WENT.TAKEN)];
              pending = pending.filter((_, at) => went[at] === CLOSE_WENT.UNREACHED);

              return went;
            }),
          {
            refused: () =>
              pending.length > 0
                ? closedNote(taken.length, keyed.length - taken.length)
                : taken.length === 0
                  ? closedNote(0, keyed.length)
                  : taken.length < keyed.length && taken.every(({ item }) => item.needsReply)
                    ? closedNote(taken.length, keyed.length - taken.length)
                    : undefined,
            retry: () => pending.length > 0,
            went: BUZZ.SUCCESS,
            done: () => {
              const undoable = taken.filter(({ item }) => !item.needsReply);

              if (undoable.length === 0) return;
              settled(
                undoable,
                SETTLE.RESOLVE,
                taken.length === keyed.length
                  ? SETTLE.RESOLVE.words(taken.map(({ item }) => item))
                  : closedNote(taken.length, keyed.length - taken.length),
              );
            },
          },
        );
      },
      refresh: () =>
        acts[ACT_KIND.AGENTS_INBOX_ITEMS_RETRY]().catch(refused("Reading the inbox again")),
      refreshTasks: () =>
        acts[ACT_KIND.TASKS_REFRESH]().catch(refused("Reading the task list again")),
    };
  }, [acts, write, settled, readerId]);
}

export function useReadOnOpen(listed: { readonly item: InboxFields } | undefined): void {
  const acts = useHostActs();
  const id = listed?.item.id;
  const unread = listed !== undefined && isUnread(listed.item);
  useEffect(() => {
    if (id === undefined) return;

    if (unread)
      acts[ACT_KIND.AGENTS_INBOX_READ_STATE]({ itemId: id, unread: false }).catch(
        refused("The mark"),
      );
    dismissThreadNotifications(id).catch((cause: unknown) =>
      console.error("The thread's notifications were not removed.", cause),
    );
  }, [id]);
}

interface ThreadMediaRead {
  readonly sources: ReadonlyMap<string, string | null>;
  readonly sizes: ReadonlyMap<string, string>;
  readonly pictureSizes: ReadonlyMap<string, ImageDimensions>;
}

export interface ThreadFiles extends ThreadMediaRead {
  readonly sourceOf: (attachmentId: string) => PictureRef | null | undefined;
  readonly retry: (attachmentId: string) => void;
}

function addressed(each: InboxMessageMedia): boolean {
  return each.kind === INBOX_MEDIA.PICTURE || each.kind === INBOX_MEDIA.VIDEO;
}

async function sourceOf(
  each: InboxMessageMedia,
  read: { readonly contentType: string; readonly base64: string },
): Promise<string> {
  switch (each.kind) {
    case INBOX_MEDIA.VIDEO:
    case INBOX_MEDIA.AUDIO:
      return cachedPlayed(INBOX_MEDIA_PREFIX, each.attachmentId, read.contentType, read.base64);
    case INBOX_MEDIA.FILE:
      return cachedFile(
        INBOX_MEDIA_PREFIX,
        each.attachmentId,
        each.name,
        each.mediaType,
        read.base64,
      );
    case INBOX_MEDIA.PICTURE: {
      const written = await cachedPicture(
        INBOX_MEDIA_PREFIX,
        each.attachmentId,
        read.contentType,
        read.base64,
      );

      return written ?? `data:${read.contentType};base64,${read.base64}`;
    }
  }
}

function withRead(
  held: ThreadMediaRead,
  each: InboxMessageMedia,
  source: string,
  size: string,
  pictureSize: ImageDimensions | undefined,
): ThreadMediaRead {
  return {
    sources: new Map(held.sources).set(each.attachmentId, source),
    sizes: new Map(held.sizes).set(each.attachmentId, size),
    pictureSizes:
      pictureSize === undefined
        ? held.pictureSizes
        : new Map(held.pictureSizes).set(each.attachmentId, pictureSize),
  };
}

export interface ThreadMediaAsk {
  readonly itemId: string;
  readonly media: readonly InboxMessageMedia[];
}

type ThreadsMediaRead = ReadonlyMap<string, ThreadMediaRead>;

function withItemRead(
  held: ThreadsMediaRead,
  itemId: string,
  landed: (was: ThreadMediaRead) => ThreadMediaRead,
): ThreadsMediaRead {
  return new Map(held).set(itemId, landed(held.get(itemId) ?? NOTHING_READ));
}

export function useThreadsMedia(
  threads: readonly ThreadMediaAsk[],
  pending?: (itemId: string, attachmentId: string) => InboxHeldFile | undefined,
): (itemId: string) => ThreadFiles {
  const acts = useHostActs();
  const [read, setRead] = useState<ThreadsMediaRead>(new Map());
  const [retries, setRetries] = useState(0);
  const asked = useRef(new Map<string, Set<string>>());

  useEffect(() => {
    for (const { itemId, media } of threads) {
      const ids = asked.current.get(itemId) ?? new Set<string>();
      asked.current.set(itemId, ids);

      for (const each of media) {
        if (ids.has(each.attachmentId)) continue;
        ids.add(each.attachmentId);

        const failed = (cause: unknown) => {
          refused("Reading a thread's file")(cause);
          setRead((held) =>
            withItemRead(held, itemId, (was) => ({
              ...was,
              sources: new Map(was.sources).set(each.attachmentId, null),
            })),
          );
        };

        const held = pending?.(itemId, each.attachmentId);

        if (held === undefined && addressed(each)) continue;

        if (held !== undefined) {
          void sourceOf(each, held)
            .then((source) =>
              setRead((was) =>
                withItemRead(was, itemId, (item) =>
                  withRead(item, each, source, sizeLabel(held.base64), held.pictureSize),
                ),
              ),
            )
            .catch(failed);
          continue;
        }

        serviceFile(
          acts,
          { owner: PICTURE_OWNER.INBOX, itemId, attachmentId: each.attachmentId },
          each.name,
        )
          .then((file) =>
            setRead((was) =>
              withItemRead(was, itemId, (item) =>
                withRead(item, each, file.uri, formatBytes(file.bytes), undefined),
              ),
            ),
          )
          .catch(failed);
      }
    }
  }, [acts, threads, retries, pending]);

  const retry = useCallback((itemId: string, attachmentId: string) => {
    asked.current.get(itemId)?.delete(attachmentId);
    setRead((held) =>
      withItemRead(held, itemId, (was) => {
        const sources = new Map(was.sources);
        sources.delete(attachmentId);

        return { ...was, sources };
      }),
    );
    setRetries((count) => count + 1);
  }, []);

  const drawn = useMemo(
    () =>
      new Map(
        threads.map(({ itemId, media }) => [
          itemId,
          media.reduce((was, each) => {
            const bytes =
              each.kind !== INBOX_MEDIA.PICTURE || was.sources.has(each.attachmentId)
                ? undefined
                : pending?.(itemId, each.attachmentId);

            return bytes === undefined
              ? was
              : withRead(
                  was,
                  each,
                  `data:${bytes.contentType};base64,${bytes.base64}`,
                  sizeLabel(bytes.base64),
                  bytes.pictureSize,
                );
          }, read.get(itemId) ?? NOTHING_READ),
        ]),
      ),
    [threads, pending, read],
  );

  const owned = useMemo(
    () =>
      threads.map(({ itemId, media }) => ({
        ownerId: itemId,
        ids: media.flatMap((each) =>
          addressed(each) && pending?.(itemId, each.attachmentId) === undefined
            ? [each.attachmentId]
            : [],
        ),
      })),
    [threads, pending],
  );

  const picturesOf = useOwnersPictures(PICTURE_OWNER.INBOX, owned);

  const refs = useMemo(
    () => new Map(owned.map(({ ownerId, ids }) => [ownerId, new Set(ids)])),
    [owned],
  );

  return useCallback(
    (itemId: string): ThreadFiles => {
      const files = drawn.get(itemId) ?? NOTHING_READ;
      const kept = refs.get(itemId);
      const pictures = picturesOf(itemId);

      return {
        ...files,
        sourceOf: (attachmentId) => {
          if (files.sources.has(attachmentId)) return files.sources.get(attachmentId);

          return kept?.has(attachmentId) === true ? pictures.refOf(attachmentId) : undefined;
        },
        retry: (attachmentId) => {
          retry(itemId, attachmentId);

          if (kept?.has(attachmentId) === true) pictures.retry(attachmentId);
        },
      };
    },
    [drawn, refs, picturesOf, retry],
  );
}

export function useThreadMedia(
  itemId: string | undefined,
  media: readonly InboxMessageMedia[],
  pending?: (itemId: string, attachmentId: string) => InboxHeldFile | undefined,
): ThreadFiles {
  const threads = useMemo(() => (itemId === undefined ? [] : [{ itemId, media }]), [itemId, media]);

  const filesOf = useThreadsMedia(threads, pending);

  return useMemo(() => filesOf(itemId ?? ""), [filesOf, itemId]);
}
