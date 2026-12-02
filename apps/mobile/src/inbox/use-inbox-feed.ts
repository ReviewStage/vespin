// use-inbox-feed.ts -- the Inbox as one feed on the phone: every thread the reader is in, in the chosen workspace, one entry each, in the order the shared model holds while the screen stands, narrowed to Needs you or Unread.

import { signedInAccountId } from "@repo/credentials/snapshot";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_LIST,
  type FeedEntry,
  type FeedList,
  type FeedListShown,
  type FeedOrdered,
  feedListed,
  feedNeedsYouCount,
  feedOrder,
  feedUnreadCount,
  inboxFeedEntries,
} from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectExperiment } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { INBOX_WHOLE } from "@repo/host/inbox-rows";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { EXPERIMENT } from "@repo/settings";
import { useMinute } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useAgentWindow } from "../tasks/task-windows.js";
import { useInboxShown } from "./inbox-shown.js";
import { useInboxStanding } from "./inbox-standing.js";
import { useChosenInbox, useInboxBadge } from "./use-inbox.js";
import { useManagerThreads } from "./use-manager-threads.js";

/** One entry of the phone's feed: an Inbox row under what holds it, a Manager's chat thread with its asks, or an agent the reader started that failed. */
export type PhoneFeedEntry = FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;

/** Whether the account's Inbox feed experiment is on, read off its settings. */
const selectFeedOn = selectExperiment(EXPERIMENT.INBOX_FEED);

/** The account signed in, the reader whose agents' failures the feed tells. */
function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

/** Whether the account has the Inbox feed experiment on, which stands the feed in the Inbox's list; off while its settings are unread. */
export function useInboxFeedOn(): boolean {
  return useQuery({ ...appStateQuery, select: selectFeedOn }).data === true;
}

/** No entry, the same array every render while nothing is read. */
const NO_THREADS: readonly never[] = [];

/** No key held, as a list holds none as it is chosen. */
const NO_KEYS: readonly string[] = [];

/** The feed as the screen draws it. */
export interface InboxFeedShown {
  /** The entries in the order the screen holds, those the list chosen shows. */
  readonly entries: readonly PhoneFeedEntry[];
  /** How many entries are unread, which Unread counts. */
  readonly unreads: number;
  /** How many entries need the reader, which Needs you counts, as the tab's badge does. */
  readonly needing: number;
  /** How many entries the feed holds under every list, which says the feed drew though the list chosen shows none. */
  readonly held: number;
  /** Every entry unread, which Mark all as read marks. */
  readonly unread: readonly PhoneFeedEntry[];
  /** Where what the list chosen draws from stands (`heldRead`), so an empty feed says it was never read yet, or offers Try again where that first read failed, and otherwise that it is empty. Under Needs you that is the Inbox and the Manager threads both, since a mention in a thread needs them. */
  readonly standing: HeldStanding;
  /** Where the Inbox alone stands, whatever the list chosen, which the launch's splash waits on, since an Inbox that drew lets it go though Needs you still waits on the Manager threads. */
  readonly inbox: HeldStanding;
  /** Reads again whichever first read failed, the Inbox's or the Manager threads', as an empty feed's Try again asks it. */
  readonly retry: () => void;
  readonly readerId: string | undefined;
  /** The workspace the feed stands in, whose links its places open by. */
  readonly workspaceId: string | undefined;
}

/** The feed's entries before any list narrows them, and what they were read from. */
interface FeedEntriesRead {
  readonly entries: readonly PhoneFeedEntry[];
  readonly groupsRead: boolean;
  readonly threads: HeldStanding;
  readonly retryThreads: () => void;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
}

/**
 * The reader's feed entries in the chosen workspace, as the panel's are read
 * (`@repo/features/inbox-feed-model`): their Inbox items, every one kept,
 * the Manager chat threads they are in for the workspace's Managers, their
 * asks folded in, and, where `failures` asks, the agents they started that
 * failed, each weighed at the minute; none while `on` is off, which reads no
 * threads.
 */
function useFeedEntries(on: boolean, failures: boolean): FeedEntriesRead {
  const { groups, read, chosen } = useChosenInbox(INBOX_WHOLE);
  const workspaceId = chosen?.id;
  const { page, standing: threads, retry: retryThreads } = useManagerThreads(on);
  const managers = useWorkspaceManagers(workspaceId);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const now = useMinute();

  const agents = useAgentWindow(
    !on || !failures || readerId === undefined
      ? undefined
      : { kind: AGENT_WINDOW.STARTED_BY_MEMBER, workspaceId, userId: readerId },
  );

  // Note that the threads read spans every Manager the reader reaches, so the feed keeps the chosen workspace's alone, as its items are.
  const workspaceThreads = useMemo(() => {
    const ids = new Set(managers.map((manager) => manager.id));

    return (page?.threads ?? NO_THREADS).filter((thread) => ids.has(thread.agentId));
  }, [page, managers]);

  const entries = useMemo(
    () =>
      on
        ? inboxFeedEntries({
            groups,
            threads: workspaceThreads,
            agents: failures ? agents : NO_THREADS,
            readerId,
            now,
          })
        : NO_THREADS,
    [on, failures, groups, workspaceThreads, agents, readerId, now],
  );

  return { entries, groupsRead: read, threads, retryThreads, readerId, workspaceId };
}

/**
 * How many threads the Inbox's tab carries: where the feed is on, how many
 * of its cards need the reader (`feedNeedsYouCount`), read from the same
 * items and Manager threads the feed draws, so Needs you lists what the
 * badge counted, as the panel's sidebar counts it (`useInboxViewCount`);
 * else the list's count (`useInboxBadge`). None while the member turned the
 * Inbox off.
 */
export function useInboxTabBadge(): number {
  const feedOn = useInboxFeedOn();
  const { entries } = useFeedEntries(feedOn, false);
  const listed = useInboxBadge();
  const shown = useInboxShown();

  if (!feedOn) return listed;

  return shown ? feedNeedsYouCount(entries) : 0;
}

/** Where what both `one` and `other` draw from stands: failed where either first read failed, never read where either is, else as `one` stands. */
function bothStanding(one: HeldStanding, other: HeldStanding): HeldStanding {
  if (one === HELD_STANDING.NEVER_FAILED || other === HELD_STANDING.NEVER_FAILED)
    return HELD_STANDING.NEVER_FAILED;

  return other === HELD_STANDING.NEVER ? other : one;
}

/** What the feed holds between deliveries: the entries it placed, the list chosen, the order it holds, and what the list shows. */
interface HeldFeed {
  readonly entries: readonly PhoneFeedEntry[];
  readonly list: FeedList;
  readonly ordered: FeedOrdered<PhoneFeedEntry>;
  readonly listed: FeedListShown<PhoneFeedEntry>;
}

/** The entries placed in the order `was` held (`feedOrder`), and what the list shows of them, keeping what it showed only while the same list stood before, so choosing a list again shows only what it takes then (`feedListed`). */
function heldFeed(
  was: HeldFeed | undefined,
  entries: readonly PhoneFeedEntry[],
  list: FeedList,
): HeldFeed {
  const ordered = feedOrder(was?.ordered.order, entries);
  const kept = was?.list === list ? was.listed.held : NO_KEYS;

  return { entries, list, ordered, listed: feedListed(ordered.entries, list, kept) };
}

/**
 * The reader's feed in the chosen workspace, as the panel's draws it
 * (`useFeedEntries`), ordered newest activity first as the screen opens
 * and held so from then on (`feedOrder`), and narrowed to what needs the
 * reader or what is unread as `list` says, an entry read or answered under
 * it keeping its place until another list is chosen (`feedListed`).
 */
export function useInboxFeed(list: FeedList): InboxFeedShown {
  const {
    entries,
    groupsRead: read,
    threads,
    retryThreads,
    readerId,
    workspaceId,
  } = useFeedEntries(true, true);

  const acts = useHostActs();
  const inbox = useInboxStanding(read);
  const drawnFrom = list === FEED_LIST.NEEDS_YOU ? bothStanding(inbox, threads) : inbox;

  // Note that Try again reads again only what failed, the Inbox's read and the Manager threads' alike.
  const retry = useCallback(() => {
    if (threads === HELD_STANDING.NEVER_FAILED) retryThreads();

    if (inbox === HELD_STANDING.NEVER_FAILED)
      acts[ACT_KIND.AGENTS_INBOX_ITEMS_RETRY]().catch((cause: unknown) =>
        console.error("The Inbox was not read again.", cause),
      );
  }, [threads, retryThreads, inbox, acts]);

  const [held, setHeld] = useState<HeldFeed | undefined>(undefined);
  let standing = held;

  // Note that a delivery or another list places the entries anew from what was held, in the render itself, as React adjusts state that follows its props, so the held order never lags a frame behind what is drawn.
  if (standing === undefined || standing.entries !== entries || standing.list !== list) {
    standing = heldFeed(standing, entries, list);
    setHeld(standing);
  }

  const { ordered, listed } = standing;

  return useMemo(
    () => ({
      entries: listed.entries,
      unreads: feedUnreadCount(ordered.entries),
      needing: feedNeedsYouCount(ordered.entries),
      held: ordered.entries.length,
      unread: ordered.entries.filter((entry) => entry.unread),
      standing: drawnFrom,
      inbox,
      retry,
      readerId,
      workspaceId,
    }),
    [ordered, listed, drawnFrom, inbox, retry, readerId, workspaceId],
  );
}
