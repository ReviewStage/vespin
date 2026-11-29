// use-inbox-feed.ts -- the Inbox as one feed on the phone: every thread the reader is in, in the chosen workspace, one entry each, in the order the shared model holds while the screen stands, and Unreads.

import { signedInAccountId } from "@repo/credentials/snapshot";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  type FeedEntry,
  type FeedOrdered,
  type FeedUnreadsShown,
  feedOrder,
  feedUnreadCount,
  feedUnreads,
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
import { useChosenInbox } from "./use-inbox.js";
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

/** No key held, as Unreads holds none while it is off. */
const NO_KEYS: readonly string[] = [];

/** The feed as the screen draws it. */
export interface InboxFeedShown {
  /** The entries in the order the screen holds, Unreads' alone while it stands. */
  readonly entries: readonly PhoneFeedEntry[];
  /** How many entries are unread, which Unreads counts. */
  readonly unreads: number;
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

/** What the feed holds between deliveries: the entries it placed, whether Unreads stood, the order it holds, and what Unreads lists. */
interface HeldFeed {
  readonly entries: readonly PhoneFeedEntry[];
  readonly unreadsOnly: boolean;
  readonly ordered: FeedOrdered<PhoneFeedEntry>;
  readonly unreads: FeedUnreadsShown<PhoneFeedEntry>;
}

/** The entries placed in the order `was` held (`feedOrder`), and what Unreads lists of them, keeping what it listed only while it stood before and stands still, so turning it on again lists only what is unread then (`feedUnreads`). */
function heldFeed(
  was: HeldFeed | undefined,
  entries: readonly PhoneFeedEntry[],
  unreadsOnly: boolean,
): HeldFeed {
  const ordered = feedOrder(was?.ordered.order, entries);
  const kept = unreadsOnly && was?.unreadsOnly === true ? was.unreads.held : NO_KEYS;

  return { entries, unreadsOnly, ordered, unreads: feedUnreads(ordered.entries, kept) };
}

/**
 * The reader's feed in the chosen workspace, as the panel's draws it
 * (`@repo/features/inbox-feed-model`): their Inbox items, every one kept,
 * the Manager chat threads they are in for the workspace's Managers, their
 * asks folded in, and the agents they started that failed, each weighed at
 * the minute; ordered newest activity first as the screen opens and held so
 * from then on (`feedOrder`), and narrowed to Unreads while `unreadsOnly`
 * stands, an entry read under it keeping its place until it is turned off
 * (`feedUnreads`).
 */
export function useInboxFeed(unreadsOnly: boolean): InboxFeedShown {
  const { groups, read, chosen } = useChosenInbox(INBOX_WHOLE);
  const workspaceId = chosen?.id;
  const { page } = useManagerThreads();
  const managers = useWorkspaceManagers(workspaceId);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const { data: feed = INBOX_FEED.READING } = useQuery({
    ...appStateQuery,
    select: selectInboxFeed,
  });

  const now = useMinute();

  const agents = useAgentWindow(
    readerId === undefined
      ? undefined
      : { kind: AGENT_WINDOW.STARTED_BY_MEMBER, workspaceId, userId: readerId },
  );

  // Note that the threads read spans every Manager the reader reaches, so the feed keeps the chosen workspace's alone, as its items are.
  const threads = useMemo(() => {
    const ids = new Set(managers.map((manager) => manager.id));

    return (page?.threads ?? NO_THREADS).filter((thread) => ids.has(thread.agentId));
  }, [page, managers]);

  const entries = useMemo(
    () => inboxFeedEntries({ groups, threads, agents, readerId, now }),
    [groups, threads, agents, readerId, now],
  );

  const [held, setHeld] = useState<HeldFeed | undefined>(undefined);
  let standing = held;

  // Note that a delivery or a turn of Unreads places the entries anew from what was held, in the render itself, as React adjusts state that follows its props, so the held order never lags a frame behind what is drawn.
  if (
    standing === undefined ||
    standing.entries !== entries ||
    standing.unreadsOnly !== unreadsOnly
  ) {
    standing = heldFeed(standing, entries, unreadsOnly);
    setHeld(standing);
  }

  const { ordered, unreads } = standing;

  return useMemo(
    () => ({
      entries: unreadsOnly ? unreads.entries : ordered.entries,
      unreads: feedUnreadCount(ordered.entries),
      unread: ordered.entries.filter((entry) => entry.unread),
      feed,
      read,
      readerId,
      workspaceId,
    }),
    [ordered, unreads, unreadsOnly, feed, read, readerId, workspaceId],
  );
}
