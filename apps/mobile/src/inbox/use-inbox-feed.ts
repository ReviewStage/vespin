// use-inbox-feed.ts -- the Inbox as one feed on the phone: every thread the reader is in, in the chosen workspace, one entry each, in the order the shared model holds while the screen stands, narrowed to Needs you or Unread.

import { signedInAccountId } from "@repo/credentials/snapshot";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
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
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  INBOX_FEED,
  type InboxFeed,
  selectExperiment,
  selectInboxFeed,
} from "@repo/host/app-state-reads";
import { INBOX_WHOLE } from "@repo/host/inbox-rows";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { EXPERIMENT } from "@repo/settings";
import { useMinute } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useAgentWindow } from "../tasks/task-windows.js";
import { useInboxShown } from "./inbox-shown.js";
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
  /** Where the Manager threads read stands, which an empty Needs you waits on before saying the reader is caught up, since a mention in a thread needs them. */
  readonly threads: ThreadsRead;
  /** Reads the Manager threads again after their read failed, as an empty Needs you's Try again asks it. */
  readonly retryThreads: () => void;
  /** Every entry unread, which Mark all as read marks. */
  readonly unread: readonly PhoneFeedEntry[];
  /** Where the account's Inbox read stands, so an empty feed says it still reads, or could not. */
  readonly feed: InboxFeed;
  /** Whether the Inbox's rows answered, so the feed never says it is empty before they have. */
  readonly read: boolean;
  readonly readerId: string | undefined;
  /** The workspace the feed stands in, whose links its places open by. */
  readonly workspaceId: string | undefined;
}

/** Where the account's Manager threads read stands. */
export const THREADS_READ = {
  READING: "reading",
  READ: "read",
  FAILED: "failed",
} as const;

export type ThreadsRead = (typeof THREADS_READ)[keyof typeof THREADS_READ];

/** The feed's entries before any list narrows them, and what they were read from. */
interface FeedEntriesRead {
  readonly entries: readonly PhoneFeedEntry[];
  readonly groupsRead: boolean;
  readonly threads: ThreadsRead;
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
  const { page, failed, retry: retryThreads } = useManagerThreads(on);
  const managers = useWorkspaceManagers(workspaceId);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const now = useMinute();

  const agents = useAgentWindow(
    !on || !failures || readerId === undefined
      ? undefined
      : { kind: AGENT_WINDOW.STARTED_BY_MEMBER, workspaceId, userId: readerId },
  );

  // Note that the threads read spans every Manager the reader reaches, so the feed keeps the chosen workspace's alone, as its items are.
  const threads = useMemo(() => {
    const ids = new Set(managers.map((manager) => manager.id));

    return (page?.threads ?? NO_THREADS).filter((thread) => ids.has(thread.agentId));
  }, [page, managers]);

  const entries = useMemo(
    () =>
      on
        ? inboxFeedEntries({
            groups,
            threads,
            agents: failures ? agents : NO_THREADS,
            readerId,
            now,
          })
        : NO_THREADS,
    [on, failures, groups, threads, agents, readerId, now],
  );

  const threadsRead = failed
    ? THREADS_READ.FAILED
    : page === undefined
      ? THREADS_READ.READING
      : THREADS_READ.READ;

  return { entries, groupsRead: read, threads: threadsRead, retryThreads, readerId, workspaceId };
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

  const { data: feed = INBOX_FEED.READING } = useQuery({
    ...appStateQuery,
    select: selectInboxFeed,
  });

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
      threads,
      retryThreads,
      unread: ordered.entries.filter((entry) => entry.unread),
      feed,
      read,
      readerId,
      workspaceId,
    }),
    [ordered, listed, threads, retryThreads, feed, read, readerId, workspaceId],
  );
}
