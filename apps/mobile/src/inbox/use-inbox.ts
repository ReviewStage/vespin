/**
 * use-inbox.ts -- the Inbox as the app's screens read and act on it: its listing under a scope and a search, the scope kept across launches, a thread found by its id, its read marks, and its files read into what the system draws them from.
 *
 * What the list holds, in what order, and what each row says are the list
 * model's (`@repo/features/inbox-list-model`), which the panel's Inbox reads
 * too, over the holders the host's document groups
 * (`inbox-groups.tsx`); this only reads them
 * into the app's Query client and sends the panel's acts on the host's port,
 * each thread drawn with the reader's sends still out (`use-thread-answer.ts`).
 */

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

/** What a thread's videos and files are named under among the app's caches. */
const INBOX_MEDIA_PREFIX = "inbox";

/** No file of a thread read yet. */
const NOTHING_READ: ThreadMediaRead = {
  sources: new Map(),
  sizes: new Map(),
  pictureSizes: new Map(),
};

/** How one close of a batch resolve came back: taken, answered but not taken, as for a thread settled already, or never answered. */
const CLOSE_WENT = {
  TAKEN: "taken",
  UNTAKEN: "untaken",
  UNREACHED: "unreached",
} as const;

type UseChosenInboxResult = {
  /** Every holder's items as the list reads them, each as its row, the reader's sends drawn on them. */
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  /** The holders as the reach lists them, the older items All read past the feed and those `place`'s search found beside the feed's, the reader's sends drawn on them; the very `groups` where none stands. Nothing counts them. */
  readonly listed: readonly InboxGroup<InboxAnyHolder>[];
  /** The same holders' whole items, the reader's sends drawn on them, which a search reads every word of, where the document holds them; none where the phone keeps them on disk. */
  readonly whole: readonly InboxGroup<InboxAnyHolder, InboxItem>[];
  /** Whether the holders were read, so a screen never says the Inbox is empty before its rows answered. */
  readonly read: boolean;
  readonly chosen: Workspace | undefined;
  readonly workspaces: number;
};

/**
 * Every holder of Inbox items in the workspace chosen in Settings, as the
 * panel's Inbox lists the chosen workspace's alone, heard anew as another is
 * chosen; every workspace's before the account's workspaces are read. With
 * them, the workspace chosen and how many the account has, which the Inbox
 * widget names (`inbox-widget/`). Where `place` names a search asking the
 * service, All lists the items it found too.
 */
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

  // Note that the reader's sends are drawn once, over every row listed, the older ones among them, and the rows counted are the same drawn rows but the older ones.
  const listed = useSendsDrawnOnRows(readListed);
  const groups = useMemo(() => countedOf(read, readListed, listed), [read, readListed, listed]);
  const whole = useSendsDrawn(useInboxWholeGroupsIn(chosen?.id, reach));

  return { groups, listed, whole, read: answered, chosen, workspaces: workspaces.length };
}

/**
 * The groups counted among `drawn`, the listed groups `listed` with the
 * reader's sends drawn on them: the very `drawn` where `counted`, the
 * groups the feed's items alone make, are the listed ones, and otherwise
 * each holder's drawn rows the feed holds, so no older item is counted.
 */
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

/** What the Inbox lists: its rows in the list's order, what each scope counts, whether any row is unread, the reader they were read for, and where the feed they come from stands. */
export interface InboxListing {
  /** Every thread listed, in the list's order, a folded run's among them. */
  readonly listed: readonly InboxListed<InboxAnyHolder>[];
  /** The rows drawn, which Select mode and the steps reach: every thread listed but those of a run folded, bar the thread chosen (`inboxShownItems`). */
  readonly shown: readonly InboxListed<InboxAnyHolder>[];
  /** Where the pinned tasks' threads stand first, Pinned and Everything else, each under its heading (`inboxPinnedRuns`); none where every row stands in one run. */
  readonly runs: readonly InboxPinnedRun<InboxAnyHolder>[] | undefined;
  /** Where the Inbox the list draws from stands (`useInboxStanding`), so an empty list says it was never read yet, or offers Try again where that first read failed, and otherwise that it is empty. */
  readonly held: HeldStanding;
  readonly counts: InboxCounts;
  readonly readerId: string | undefined;
  /** Every line of words each thread's row says, read from its whole item, as the list's search reads them (`inboxSearchWordsOf`). */
  readonly wordsOf: (row: InboxRow) => readonly string[];
  /** The paging of the account's older items past the feed, which All's last row tells as it comes and goes; none under any other scope. */
  readonly olderPages: InboxOlderPages | undefined;
  /** Whether the service is still asked for the items the search finds past what the phone holds, which may add to what it found, so a screen never says it found nothing before the service looked. */
  readonly searching: boolean;
}

/** Every item the host holds past the feed, All's older items and each place's found ones, which a thread opened by its id is read from; the older items alone where none stands. */
function selectInboxHeldPastFeed(state: AppStateSnapshot): AppInboxItems {
  return selectInboxHeldBeyondFeed(state) ?? selectInboxOlder(state);
}

/** No run folded, for a listing whose pinned tasks' threads do not stand first. */
const NO_FOLDS: ReadonlySet<InboxRun> = new Set();

/**
 * The Inbox under `show`, narrowed by `search`, the items addressed to
 * `whose`, the reader's own where none is named, as the panel's Inbox lists
 * them until told otherwise, the item `chosen`
 * kept among them whatever the scope, as the panel keeps the item its pane
 * shows. Where `pinnedFirst` asks it, as the Inbox tab's list and its steps
 * do, the pinned tasks' threads stand first under Pinned and the rest under
 * Everything else, as the panel's Inbox stands them, and a run the reader
 * folded (`useInboxRunFolds`) draws none of its rows. Where `searchPlace`
 * names where the search is typed, as the Inbox tab's field and the Search
 * tab do, its words are asked of the service too once typing pauses
 * (`use-inbox-service-search.ts`), under All alone, since an item past what
 * the phone holds is settled long ago and no other scope lists one; the
 * items it finds are listed beside the rest, never counted, and found by the
 * listing's own search as every other is. Note that a reminder is weighed
 * on the clock as the list is drawn, so an item comes back the next time
 * the document moves after it comes due.
 */
export function useInboxListing(view: {
  readonly show: InboxShow;
  readonly search: string;
  readonly chosen?: string | undefined;
  readonly pinnedFirst?: boolean | undefined;
  /** Whom the items listed are addressed to; the reader's own where none is named. */
  readonly whose?: InboxWhose | undefined;
  /** The agent whose threads alone are listed, as the panel's agent's Inbox tab lists them; every agent's where none is given. */
  readonly agent?: string | undefined;
  /** Whether the listing reads the account's older items a page at a time under All, as the Inbox tab's own list does; a listing that draws no list of its own, such as an open thread's steps, lists those read already and reads none. */
  readonly readsOlder?: boolean | undefined;
  /** Where the search is typed, which asks the service for what it finds past what the phone holds; none for a listing whose search is the screen's alone, such as an open thread's steps. Read once, as the listing is first drawn. */
  readonly searchPlace?: InboxSearchPlace | undefined;
}): InboxListing {
  // Note that only All lists a settled thread the reader read, so only All reads every item kept; another scope reads the chosen thread beside what asks for attention, since the list keeps it once it is settled and read. An agent's Inbox reads every thread that agent posted, which the scope then narrows as it narrows the whole Inbox.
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

  // Note that the search is asked of the service only under All, which alone lists an item past the feed, and only where it is typed into a place; the items found are listed with the feed's from then on (`inbox-groups.tsx`).
  const service = useInboxServiceSearch(
    view.searchPlace ?? INBOX_SEARCH_PLACE.INBOX,
    view.search,
    view.searchPlace !== undefined && view.show === INBOX_SHOW.ALL,
  );

  const place = service.asks ? view.searchPlace : undefined;

  const { groups: reached, listed: reachedListed, whole, read } = useChosenInbox(reach, place);

  const { agent } = view;

  // Note that an agent's Inbox narrows what the read answered to the threads that agent posted, by the rule its line and the panel's tab count them by, since a read is not bound to hold its reach alone.
  const groups = useMemo(
    () => (agent === undefined ? reached : agentInboxGroups(reached, agent)),
    [reached, agent],
  );

  // What the list lists beside them: under All the older items read past the feed too, which an agent's Inbox, whose reach lays none in, never holds.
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
  // Note that All alone lists the account's older items, read a page at a time past the feed once it has been read, as the Inbox tab's last row comes on screen, and never counts them.
  const listsOlder = view.show === INBOX_SHOW.ALL && view.readsOlder === true;
  const olderPaging = useInboxOlderPages(readerId, listsOlder && read);
  const olderPages = listsOlder ? olderPaging : undefined;

  const held = useInboxStanding(read);
  const { show, search, chosen, pinnedFirst = false, whose = MINE } = view;
  const tokens = useMemo(() => searchTokens(search), [search]);
  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });
  const stored = told?.stored === true;
  const searched = useSearchedWords(stored ? tokens : NO_TOKENS);

  // What lies past the feed that the list may list: the older items All read, and the items the search found beside them while it asks.
  const beyondShown = useCallback(
    (state: AppStateSnapshot) =>
      place === undefined
        ? selectInboxOlder(state)
        : (selectInboxBeyondFeed(state, { older: true, place }) ?? selectInboxOlder(state)),
    [place],
  );

  const { data: beyond } = useQuery({ ...appStateQuery, select: beyondShown });

  // Note that the search reads every word of each thread: where the phone keeps them on disk, its title and the words typed its kept messages say, or the whole words of an item past the feed, which no kept message holds (`inboxKeptSearchWordsOf`); and otherwise its whole item's, by the row's id, as the panel's Inbox searches it, the items past the feed among them.
  const wordsOf = useMemo(() => {
    const beyondItem = (itemId: string) => inboxOlderItem(beyond, itemId);

    if (stored) return inboxKeptSearchWordsOf(searched, beyondItem);
    const byId = new Map(whole.flatMap(({ items }) => items.map((item) => [item.id, item])));

    return inboxSearchWordsOf((itemId) => byId.get(itemId) ?? beyondItem(itemId));
  }, [stored, searched, whole, beyond]);

  const folds = useInboxRunFolds();
  const folded = pinnedFirst ? folds.folded : NO_FOLDS;
  // Note that the last listing is kept where the new one lists the same rows, because a new array resets every row its list holds (`RowForEach`), as a pick in a split view's list would on each press.
  const [keep] = useState(answerKeeper<InboxListing>);

  const listing = useMemo(() => {
    const now = Date.now();
    const standing = inboxAtNow(groups, now);
    // What the list lists: what stands, and under All the older items and those the search found beside it, which nothing counts.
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

    return keep({
      listed: list.items,
      shown: inboxShownItems(list, chosen),
      runs: inboxPinnedRuns(list),
      held,
      counts: inboxCounts(standing, readerId, whose),
      readerId,
      wordsOf,
      olderPages,
      searching: service.searching,
    });
  }, [
    keep,
    groups,
    listedGroups,
    wordsOf,
    readerId,
    held,
    show,
    search,
    chosen,
    pinnedFirst,
    whose,
    folded,
    olderPages,
    service.searching,
  ]);

  // Note that All drawing no row, as a filter leaving out every item read so far, reads the next older page, since an empty run has no last row to come on screen; a search drawing none reads none, as the service's search finds what the pages do not.
  const olderDrawn = olderPages?.onDrawn;
  const drawsOlder = listing.listed.length > 0 || tokens.length > 0;

  useEffect(() => {
    olderDrawn?.(drawsOlder);
  }, [olderDrawn, drawsOlder]);

  return listing;
}

/** A thread as its screen draws it: its whole item, its sends drawn on it, with what holds it. */
export interface InboxThreadHeld {
  readonly holder: InboxAnyHolder;
  readonly item: InboxItem;
  /** Where the phone keeps the Inbox on disk, that the thread's messages are still being read, so its thread stands with only the messages its row carries until they load. */
  readonly reading?: true;
}

/** The threads either side of the thread in front, by id, and how its screen opens one; none at an end. */
export interface FrontSteps {
  readonly previous?: string | undefined;
  readonly next?: string | undefined;
  readonly go: (id: string) => void;
}

/** No thread in front to step from. */
const NO_STEPS: FrontSteps = { go: () => undefined };

/** The steps in front, with the screen that stands them; none where no screen does. */
interface StoodSteps {
  readonly owner: symbol | undefined;
  readonly steps: FrontSteps;
}

/**
 * The steps the thread in front offers, which the screen drawing it stands
 * and the iPad's K and J read. Note that it holds only what that screen draws
 * now, kept by it and told to every reader as it moves, rather than a list's
 * order kept for later, so a search or a scope the screen narrows narrows the
 * steps too, and a screen covered or gone takes its steps with it.
 */
const frontSteps = heldValue<StoodSteps>({ owner: undefined, steps: NO_STEPS });

/** Stands `steps` as the front's for `owner`, or takes them down where `steps` is none and `owner` still stands them, telling every reader. */
function standFrontSteps(owner: symbol, steps: FrontSteps | undefined): void {
  if (steps === undefined && frontSteps.read().owner !== owner) return;
  frontSteps.set(steps === undefined ? { owner: undefined, steps: NO_STEPS } : { owner, steps });
}

/**
 * Stands the threads either side of the thread a screen draws as the steps
 * in front while it is `shown`, opening one through `go`, and takes them down
 * as it is covered or leaves, unless another screen stood its own since.
 */
export function useStandFrontSteps(
  steps: { readonly previous?: string | undefined; readonly next?: string | undefined },
  go: (id: string) => void,
  shown: boolean,
): void {
  const [owner] = useState(() => Symbol("front steps"));
  // Note that the screen's latest way to open a thread is read at the press, so the steps stand anew only as the threads either side move.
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

/** The steps the thread in front offers, read anew as its screen stands them. */
export function useFrontSteps(): FrontSteps {
  return useHeldValue(frontSteps, (stood) => stood.steps);
}

/**
 * How many threads wait on the reader, which the Inbox's tab carries, as the
 * panel's Inbox counts them (`waitsOnReaderNow`): every open thread that is
 * theirs and not its agent's turn, a notice among them, but one whose
 * reminder is still ahead; none while the member turned the Inbox off,
 * since no Inbox stands to carry it.
 */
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
  /** Reads again what the thread waits on where it failed: where it stands, its task's own inbox, or the feed and the task list. */
  readonly retry: () => void;
};

/**
 * One thread by its id, with what holds it, wherever it stands in the
 * account's feed, and where that feed stands; none where the feed holds no
 * such thread, or has not answered yet. Note that a thread the feed holds
 * whose task the task list has not read yet stands as still reading, and as
 * refused where that read failed, rather than as missing; once the list is
 * read, one still with no holder is missing, as a holder an older service
 * leaves out is. Where the phone keeps the Inbox on disk, the feed stands
 * as still reading until the screen's own query of the kept items answered
 * (`threadStanding`), so a thread still loading from disk is never looked
 * for elsewhere or called missing. Note too that every
 * workspace's threads are searched, not only the chosen workspace's the list
 * shows, so a link to a thread of another workspace still opens it.
 *
 * A thread the feed, once answered, does not hold, such as a teammate's or
 * one long settled that a link names by its id alone, is found as the
 * panel's route finds it: the service says where it stands
 * (`AGENTS_INBOX_ITEM_HOME`), and its task's own inbox is followed while the
 * thread is shown (`AGENTS_INBOX_FOLLOW`), the thread drawn from that read,
 * still reading until it answers, refused where it failed, and missing where
 * the service says the account may not read it. Its Try again reads anew
 * whichever read failed, as the panel's Try again does.
 */
export function useInboxThread(id: string | undefined): UseInboxThreadResult {
  const acts = useHostActs();

  // Note that the thread's own row is read alone, whatever it is, so one long settled opens without reading every item kept, and an open reads one row from disk rather than every row beside what Open lists, which SQLite cannot filter and the push waited on (STAG-9046).
  const reach = useMemo(
    (): InboxReach =>
      id === undefined ? INBOX_ATTENTION : { kind: INBOX_REACH.THREAD, thread: id },
    [id],
  );

  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });
  const { data: older } = useQuery({ ...appStateQuery, select: selectInboxHeldPastFeed });
  const own = useInboxGroupsRead(undefined, reach);
  const keyed = useInboxThreadRowRead(id, reach);

  // Note that the thread's row as the kind's collection holds it now is drawn until the screen's own read of the kept rows groups it, so a thread a list drew stands in its push's first frame and never gives way to not drawn while that read's rows are read but its holder is not yet; only that read answering says what the feed holds (`rowsRead`).
  const keyedHolds = useMemo(() => listsThread(keyed.listed, id), [keyed.listed, id]);
  const ownHolds = useMemo(() => listsThread(own.listed, id), [own.listed, id]);
  const read = !ownHolds && keyedHolds ? keyed : own;
  const wholeRead = useInboxWholeGroupsIn(undefined, reach);
  const messages = useThreadMessages(id);
  const stored = told?.stored === true;
  // The thread's whole copy past the feed, where All read it or a search found it and the feed holds none of it, which no kept message holds.
  const olderWhole = id === undefined ? undefined : inboxOlderItem(older, id);

  // Note that where the Inbox is kept on disk the thread is made whole from its row and the messages kept for it, read as it opens, and stands with the messages its row carries until they load, so it is never looked for outside the feed, or for an older thread from its whole older copy (`listed` holds its row); a fixture run's is the document's whole item.
  // Note that whether the feed holds the thread is read once per delivery, never once for each group it scans, which searched every item of the Inbox again for every group, O(groups × items) on every delivery; and that no thread named reads nothing, as the menu bar asks while no thread stands in front.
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

  // The digest of the thread's row, while the messages kept for it are still read.
  const digest = useMemo(
    () =>
      !stored || messages !== undefined
        ? undefined
        : read.listed.flatMap((group) => group.items).find((item) => item.id === id)?.digest,
    [stored, messages, read.listed, id],
  );

  // Note that the messages the row's digest carries stand on the thread until its kept messages load, laid in under the reader's sends rather than before them, so a send's own reply, its files with it, is the one drawn under its key.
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

  // Note that the feed is answered for this thread only once the screen's own read of the items kept on disk answered too, so a thread still loading is neither looked for nor missing.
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

  // Note that a thread of the feed kept on disk says so until its messages load, so what acts on its thread, a notification's choice among it, waits for them.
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

  // Try again reads anew what failed: where the thread stands, its task's own inbox, or the feed and the task list that hold it.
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

/** Whether `groups` list the thread `id` names; never where none is named. */
function listsThread(
  groups: readonly { readonly items: readonly { readonly id: string }[] }[],
  id: string | undefined,
): boolean {
  return id !== undefined && groups.some((group) => group.items.some((item) => item.id === id));
}

/** No word typed. */
const NO_TOKENS: readonly string[] = [];

/** No message read yet of a thread kept on disk. */
const NO_MESSAGES: readonly InboxMessage[] = [];

/** The whole item a row and its thread's messages make, as a thread's screen draws it. */
function wholeOf(row: InboxRow, thread: readonly InboxMessage[]): InboxItem {
  const { digest: _digest, thread: _none, ...fields } = row;

  return { ...fields, thread };
}

/** The thread `id` names among `groups`, with what holds it; none where none holds it. */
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

/** What the read of where a thread stands is kept under, by the thread's id. */
const ITEM_HOME_KEY = "inbox-item-home";

/** Where a thread stands as read once, and how to read it again. */
interface ItemHome {
  /** None while it is read or not asked. */
  readonly home: HomeRead | undefined;
  readonly again: () => void;
}

/**
 * Where the thread `id` stands, as the service says, read once while
 * `asked`, as a link by its id alone is opened: its task and agent, missing
 * where the account may not read it, or failed where no answer came, which
 * `again` reads anew.
 */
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
    // Note that a read asked again stands as still read, rather than as the failure it is read again for.
    home: !asked || (isFetching && data === HOME_READ.FAILED) ? undefined : data,
    again: () =>
      void refetch().catch((cause: unknown) =>
        console.error("Where the thread stands was not read again.", cause),
      ),
  };
}

/** A task's own inbox as one group, where its read stands, and how to read it again. */
interface HomeGroups {
  readonly groups: readonly InboxGroup<InboxAnyHolder, InboxItem>[];
  readonly read: InboxFeed;
  readonly again: () => void;
}

/** No group of a task's own inbox. */
const NO_HOME_GROUPS: readonly InboxGroup<InboxAnyHolder, InboxItem>[] = [];

/**
 * The inbox of the task `taskId` names, followed while it is named, as one
 * group under that task as the task list holds it, where its read stands,
 * still read until it answered, or refused, and its Try again. No group
 * where none is named, the read has not answered, or the task list holds no
 * such task.
 */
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

/** Says on the console an act the host refused, which the next delivery of the document corrects. */
function refused(what: string): (cause: unknown) => void {
  return (error) => console.error(`${what} did not go.`, error);
}

/** How one Got it a read mark sent was answered: taken; passed over as settled first by someone else, which is what the mark asked; or left open because the agent changed the thread first. */
const NOD_WENT = { TAKEN: "taken", SETTLED: "settled", CHANGED: "changed" } as const;

/** A Got it's answer, or why none came: the host's failure, or no answer at all. */
type NodWent = (typeof NOD_WENT)[keyof typeof NOD_WENT] | NodUnanswered;

/** Why a Got it came back with no answer the service gave. */
interface NodUnanswered {
  readonly failure: AgentCallFailure;
}

/** Whether a Got it came back with no answer, so its Try again may send it again. */
function unanswered(went: NodWent | undefined): went is NodUnanswered {
  return Predicate.isObject(went);
}

/**
 * The Inbox's own acts, as the panel's sends them: a thread marked read or
 * unread, its reminder set or cleared, an open one resolved from its row,
 * every thread listed marked read, the feed read again, and the task list
 * that holds its threads read again. Marking threads read by hand, one,
 * several or every one, also acknowledges each of the reader's own notices
 * among them that opening would (`settledOnRead`), as the panel's marks do
 * (`use-inbox-read-marks.ts`), so a thread that asks nothing stops waiting on
 * them; a question keeps waiting, and so does a notice put away under a
 * reminder still ahead. The notices go as Got it does, with one Undo that
 * has them wait again.
 */
export function useInboxActs(): {
  /** Marks a thread read or unread, a notice marked read acknowledged too. */
  readonly mark: (item: InboxRow, unread: boolean) => void;
  /** Sets the thread's reminder for an instant, on its message `messageId` or on the thread as a whole, or clears it where `until` is null, which the host draws at once, as it draws a mark. */
  readonly remind: (itemId: string, until: number | null, messageId?: string) => void;
  /** Resolves an open thread against the revision its row drew, as the thread's own Resolve does, buzzing as it lands or is refused, and offering Undo once it went. */
  readonly resolve: (item: InboxFields) => void;
  /** Marks every thread given that is unread as read, and acknowledges the notices among them. */
  readonly markAll: (items: readonly InboxRow[]) => void;
  /** Marks several threads read or unread at once, as one write, saying how many the service took where it refused some; those marked read acknowledged as one does. */
  readonly markMany: (items: readonly InboxRow[], unread: boolean) => void;
  /** Reads a card's threads as reading it does: the unread ones marked read, and every notice among them that waits to be acknowledged acknowledged, a read one whose reminder came due among them; a read one is never marked read again, which would read past an update landing meanwhile. */
  readonly readEach: (items: readonly InboxRow[]) => void;
  /** Sets or clears the reminder of several threads at once, as one write. */
  readonly remindMany: (itemIds: readonly string[], until: number | null) => void;
  /** Resolves several open threads at once, each against the revision its row drew, as one write, offering one Undo that takes back every one that went. */
  readonly resolveMany: (items: readonly InboxFields[]) => void;
  readonly refresh: () => Promise<void>;
  readonly refreshTasks: () => Promise<void>;
} {
  const acts = useHostActs();
  const write = useWrite();
  const settled = useSettleUndo();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  return useMemo(() => {
    // Note that each nod goes at the revision the thread was marked on, so an agent's change since is never acknowledged unseen, and one settled first by someone else is passed over quietly, since what the mark asked already stands.
    const nodRead = (items: readonly InboxRow[]) => {
      const now = Date.now();

      const keyed: readonly SettledThread[] = items.flatMap((item) =>
        settledOnRead(item, readerId, now) ? [{ item, key: randomUUID() }] : [],
      );

      if (keyed.length === 0) return;
      // Note that Try again sends again only the nods no answer reached, under the same keys, so none goes twice; one the agent changed first was answered and never takes.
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
          // Note that a nod no answer reached says why and offers Try again, the Undo coming once they go, since the one notice draws Try again or Undo, never both; one the agent changed first says so, in the Undo's notice where others went.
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

    // Marks several threads read or unread at once, as one write, nodding none of them, which `markMany` and a card's own read (`readEach`) go through.
    const markState = (items: readonly InboxRow[], unread: boolean) => {
      if (items.length === 0) return;
      const itemIds = items.map((item) => item.id);
      // Note that Try again sends only the marks that did not land, and the note counts every mark that did.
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
        // Note that one key stands for the press, so Try again resolves the thread once.
        const clientKey = randomUUID();
        // Note that the resolve says so with its Undo as it is pressed, its Undo going by the key it is sent under, and the notice is withdrawn where it did not go, since a refusal said while the phone is offline says no notice in its place. An item whose agent hears its close (`needsReply`, every ask) offers none, since the service never takes back what the agent was told.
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
            // Note that a thread answered or resolved already offers no Try again, which could never take.
            retry: (answer) => "failure" in answer,
            went: BUZZ.SUCCESS,
            // Note that a Try again that went offers Undo again, as the refusal's notice took the press's place.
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
      // Note that every item is nodded in one write, so one notice offers the Undo for every Got it.
      readEach: (items) => {
        nodRead(items);
        markState(items.filter(isUnread), false);
      },
      remindMany: (itemIds, until) => {
        if (itemIds.length === 0) return;
        // Note that Try again sends only the reminders that did not land.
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
        // Note that one key stands for each thread's press, so the closes never go twice, and Try again sends again only the closes no answer reached, under the same keys; one the service answered untaken never takes.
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
            // Note that a resolve with closes no answer reached says how many went and offers Try again for the rest, since the one notice draws Try again or Undo, never both; the Undo once they go covers every close taken. One none of whose closes went says so, and one whose untaken closes were answered says how many in the notice that offers the Undo.
            // Note that a batch whose only closes that went were asks, which offer no Undo, says how many went here instead, since no Undo's notice will.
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
            // Note that the Undo takes back only the closes the service can, never one whose agent heard it (`needsReply`, every ask), while the note still counts every close that went.
            done: () => {
              const undoable = taken.filter(({ item }) => !item.needsReply);

              if (undoable.length === 0) return;
              // Note that the notice names every close that went, asks among them, while its Undo takes back only those it can.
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

/**
 * Marks the thread read once it is opened, as the panel's pane does, and
 * once again each time it is opened anew; a thread read already is told
 * nothing. Its notifications still shown are removed as it opens, read or
 * not, since the thread is on screen.
 */
export function useReadOnOpen(listed: { readonly item: InboxFields } | undefined): void {
  const acts = useHostActs();
  const id = listed?.item.id;
  const unread = listed !== undefined && isUnread(listed.item);
  // Note that the mark is sent as a thread opens, never again as it is read, so only the thread's id moves it.
  useEffect(() => {
    if (id === undefined) return;

    // Note that the mark goes quietly, whatever comes back, since no person pressed for it.
    if (unread)
      acts[ACT_KIND.AGENTS_INBOX_READ_STATE]({ itemId: id, unread: false }).catch(
        refused("The mark"),
      );
    dismissThreadNotifications(id).catch((cause: unknown) =>
      console.error("The thread's notifications were not removed.", cause),
    );
  }, [id]);
}

/** A thread's files as read: what each is drawn from, and how big each is, in words, by its attachment. */
interface ThreadMediaRead {
  /** What each file is drawn from, by its attachment: an address once read, `null` once its read failed, and absent while it is on its way. */
  readonly sources: ReadonlyMap<string, string | null>;
  readonly sizes: ReadonlyMap<string, string>;
  /** The size each picture's header states, in pixels, by its attachment, which it stands at before it decodes. */
  readonly pictureSizes: ReadonlyMap<string, ImageDimensions>;
}

/** A thread's files as read, and what reads one that failed again. */
export interface ThreadFiles extends ThreadMediaRead {
  /** What a file is drawn from, by its attachment: a picture or a recording the service keeps by its id, which it reads where it is drawn under the thread's `PicturesProvider`, or any other file's address once read, `null` once its read failed, and none while it is on its way. */
  readonly sourceOf: (attachmentId: string) => PictureRef | null | undefined;
  /** Reads a file whose read failed again, by its attachment, standing it on its way meanwhile. */
  readonly retry: (attachmentId: string) => void;
}

/** Whether a thread's file is drawn or played from the service's address, as a picture or a recording is, rather than read through the host. */
function addressed(each: InboxMessageMedia): boolean {
  return each.kind === INBOX_MEDIA.PICTURE || each.kind === INBOX_MEDIA.VIDEO;
}

/** What a file of the thread is read into, by its kind: its address under the app's caches, or a picture's `data:` address where no file can be named for its type. */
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
      // Note that a picture is written to a file as it lands, as an agent's is, so a press opens Quick Look on that file at once rather than hashing and writing its bytes first.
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

/** The files read with one more landed: what it is drawn from, its size in words, and a picture's size in pixels, as its header states it. */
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

/** One thread whose files a surface draws: its item, and the files its messages name. */
export interface ThreadMediaAsk {
  readonly itemId: string;
  readonly media: readonly InboxMessageMedia[];
}

/** Each item's files as read, by the item. */
type ThreadsMediaRead = ReadonlyMap<string, ThreadMediaRead>;

/** The files read with one more of `itemId`'s landed (`withRead`). */
function withItemRead(
  held: ThreadsMediaRead,
  itemId: string,
  landed: (was: ThreadMediaRead) => ThreadMediaRead,
): ThreadsMediaRead {
  return new Map(held).set(itemId, landed(held.get(itemId) ?? NOTHING_READ));
}

/**
 * What each file of a surface's threads is drawn from, by its item and its
 * attachment: a picture or a recording the service keeps by its id, which
 * it reads where it is drawn under that item's `PicturesProvider` and
 * expo-image or expo-video loads from the service's address
 * (`useOwnersPictures`); a sound clip, as its M4A copy where the service
 * keeps one, and any other file, such as a PDF, downloaded once under the
 * app's caches with the header its read carries (`serviceFile`), which the
 * system's audio strip, Quick Look, and the share sheet read; and a reply's
 * file still on its way, from the reply's own bytes. Each comes with its
 * size in words, which a file's chip says. One still on its way is absent,
 * and one that could not be read is `null` until `retry` reads it again.
 * Note that each file is asked for once while the surface stands, whatever
 * `threads` name it, because a thread's item is made anew on every change
 * to it, its read mark as it opens among them; one whose read failed is
 * asked for again only by its Try again. A thread's page reads its one
 * thread (`useThreadMedia`); a Manager's feed card, its asks' several.
 */
export function useThreadsMedia(
  threads: readonly ThreadMediaAsk[],
  pending?: (itemId: string, attachmentId: string) => InboxHeldFile | undefined,
): (itemId: string) => ThreadFiles {
  const acts = useHostActs();
  const [read, setRead] = useState<ThreadsMediaRead>(new Map());
  // How many times a file was read again, which asks the effect to read what was let go.
  const [retries, setRetries] = useState(0);
  // The attachments asked for, by item.
  const asked = useRef(new Map<string, Set<string>>());

  useEffect(() => {
    for (const { itemId, media } of threads) {
      const ids = asked.current.get(itemId) ?? new Set<string>();
      asked.current.set(itemId, ids);

      for (const each of media) {
        if (ids.has(each.attachmentId)) continue;
        ids.add(each.attachmentId);

        // Note that a read that fails is marked failed, so its file says so with Try again rather than spinning on, and stays asked until Try again lets it go.
        const failed = (cause: unknown) => {
          refused("Reading a thread's file")(cause);
          setRead((held) =>
            withItemRead(held, itemId, (was) => ({
              ...was,
              sources: new Map(was.sources).set(each.attachmentId, null),
            })),
          );
        };

        // Note that a file of a reply still on its way is drawn from the reply's own bytes, since the service names its files only once a read carries the reply.
        const held = pending?.(itemId, each.attachmentId);

        // Note that a picture or a recording the service keeps is drawn from its address where it stands, never read here.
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

        // Note that a clip or a file is downloaded once under the app's caches with the header its read carries, its M4A copy where the service keeps one, and found there on its next read (`serviceFile`).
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

  // Note that a picture of a reply still held is drawn from its bytes, at the size read from its header as it was sent, in the render that first draws it, rather than after the read above lands, so its bubble never stands as a spinner or at another shape first.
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

  // Note that the pictures and recordings the service keeps are read ahead by their ids, which nothing here listens to, so one landing draws that file alone.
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
          // Note that a failed read of a reply's own bytes is let go too, so a picture that was pending and now stands by its id draws from its address again.
          retry(itemId, attachmentId);

          if (kept?.has(attachmentId) === true) pictures.retry(attachmentId);
        },
      };
    },
    [drawn, refs, picturesOf, retry],
  );
}

/** What each of one thread's files is drawn from, by its attachment, as `useThreadsMedia` reads a surface's threads; nothing while no thread is named. */
export function useThreadMedia(
  itemId: string | undefined,
  media: readonly InboxMessageMedia[],
  pending?: (itemId: string, attachmentId: string) => InboxHeldFile | undefined,
): ThreadFiles {
  const threads = useMemo(() => (itemId === undefined ? [] : [{ itemId, media }]), [itemId, media]);

  const filesOf = useThreadsMedia(threads, pending);

  return useMemo(() => filesOf(itemId ?? ""), [filesOf, itemId]);
}
