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
import { useManagerThreads, useManagerThreadsPaged } from "./use-manager-threads.js";

export type PhoneFeedEntry = FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;

const selectFeedOn = selectExperiment(EXPERIMENT.INBOX_FEED);

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

export function useInboxFeedOn(): boolean {
  return useQuery({ ...appStateQuery, select: selectFeedOn }).data === true;
}

const NO_THREADS: readonly never[] = [];

const NO_KEYS: readonly string[] = [];

export interface InboxFeedShown {
  readonly entries: readonly PhoneFeedEntry[];
  readonly unreads: number;
  readonly needing: number;
  readonly held: number;
  readonly unread: readonly PhoneFeedEntry[];
  readonly standing: HeldStanding;
  readonly inbox: HeldStanding;
  readonly retry: () => void;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  /** Told whether the feed's last card stands on the screen, which reads older Manager threads in; none where none are read. */
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
  /** Reads the older Manager threads whose read failed again; none while none failed. */
  readonly retryOlder: (() => void) | undefined;
}

interface FeedEntriesRead {
  readonly entries: readonly PhoneFeedEntry[];
  readonly groupsRead: boolean;
  readonly threads: HeldStanding;
  readonly retryThreads: () => void;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
  readonly retryOlder: (() => void) | undefined;
}

function useFeedEntries(on: boolean, failures: boolean): FeedEntriesRead {
  const { groups, read, chosen } = useChosenInbox(INBOX_WHOLE);
  const workspaceId = chosen?.id;
  const { page, standing: threads, retry: retryThreads } = useManagerThreads(on);
  const managers = useWorkspaceManagers(workspaceId);
  const paged = useManagerThreadsPaged(on ? page : undefined, workspaceId);
  const { onAtEnd, retryOlder } = paged;
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const now = useMinute();

  const agents = useAgentWindow(
    !on || !failures || readerId === undefined
      ? undefined
      : { kind: AGENT_WINDOW.STARTED_BY_MEMBER, workspaceId, userId: readerId },
  );

  const workspaceThreads = useMemo(() => {
    const ids = new Set(managers.map((manager) => manager.id));

    return paged.threads.filter((thread) => ids.has(thread.agentId));
  }, [paged.threads, managers]);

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

  return {
    entries,
    groupsRead: read,
    threads,
    retryThreads,
    readerId,
    workspaceId,
    onAtEnd,
    retryOlder,
  };
}

export function useInboxTabBadge(): number {
  const feedOn = useInboxFeedOn();
  const { entries } = useFeedEntries(feedOn, false);
  const listed = useInboxBadge();
  const shown = useInboxShown();

  if (!feedOn) return listed;

  return shown ? feedNeedsYouCount(entries) : 0;
}

function bothStanding(one: HeldStanding, other: HeldStanding): HeldStanding {
  if (one === HELD_STANDING.NEVER_FAILED || other === HELD_STANDING.NEVER_FAILED)
    return HELD_STANDING.NEVER_FAILED;

  return other === HELD_STANDING.NEVER ? other : one;
}

interface HeldFeed {
  readonly entries: readonly PhoneFeedEntry[];
  readonly list: FeedList;
  readonly ordered: FeedOrdered<PhoneFeedEntry>;
  readonly listed: FeedListShown<PhoneFeedEntry>;
}

function heldFeed(
  was: HeldFeed | undefined,
  entries: readonly PhoneFeedEntry[],
  list: FeedList,
): HeldFeed {
  const ordered = feedOrder(was?.ordered.order, entries);
  const kept = was?.list === list ? was.listed.held : NO_KEYS;

  return { entries, list, ordered, listed: feedListed(ordered.entries, list, kept) };
}

export function useInboxFeed(list: FeedList): InboxFeedShown {
  const {
    entries,
    groupsRead: read,
    threads,
    retryThreads,
    readerId,
    workspaceId,
    onAtEnd,
    retryOlder,
  } = useFeedEntries(true, true);

  const acts = useHostActs();
  const inbox = useInboxStanding(read);
  const drawnFrom = list === FEED_LIST.NEEDS_YOU ? bothStanding(inbox, threads) : inbox;

  const retry = useCallback(() => {
    if (threads === HELD_STANDING.NEVER_FAILED) retryThreads();

    if (inbox === HELD_STANDING.NEVER_FAILED)
      acts[ACT_KIND.AGENTS_INBOX_ITEMS_RETRY]().catch((cause: unknown) =>
        console.error("The Inbox was not read again.", cause),
      );
  }, [threads, retryThreads, inbox, acts]);

  const [held, setHeld] = useState<HeldFeed | undefined>(undefined);
  let standing = held;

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
      onAtEnd,
      retryOlder,
    }),
    [ordered, listed, drawnFrom, inbox, retry, readerId, workspaceId, onAtEnd, retryOlder],
  );
}
