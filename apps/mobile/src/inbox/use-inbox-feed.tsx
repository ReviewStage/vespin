import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { catchUpAsks, managerInboxLine } from "@repo/features/catch-up-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_NOTHING_LAID,
  type FeedEntry,
  type FeedLaid,
  type FeedLaidOut,
  type FeedOrdered,
  feedEntriesKept,
  feedEntryHandled,
  feedLay,
  feedNeedsYouCount,
  feedOrder,
  feedUnreadCount,
  inboxFeedEntries,
} from "@repo/features/inbox-feed-model";
import {
  type AgentThreadsLine,
  agentInboxGroups,
  type InboxAnyHolder,
} from "@repo/features/inbox-list-model";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import {
  HELD_STANDING,
  type HeldStanding,
  inboxFeedStanding,
  standingHolds,
} from "@repo/host/held-read";
import { INBOX_REACH, INBOX_WHOLE, type InboxReach } from "@repo/host/inbox-rows";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { useMinute } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { useAwayFromFront } from "../away-from-front.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useAgentRow, useAgentWindow } from "../tasks/task-windows.js";
import { useChosenInbox } from "./inbox-groups.js";
import { useInboxStanding } from "./inbox-standing.js";
import { useManagerThreads, useManagerThreadsPaged } from "./use-manager-threads.js";

export type PhoneFeedEntry = FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;

const NO_THREADS: readonly never[] = [];

export interface InboxFeedShown {
  readonly entries: readonly PhoneFeedEntry[];
  readonly needsYou: readonly PhoneFeedEntry[];
  readonly fresh: readonly PhoneFeedEntry[];
  readonly earlier: readonly PhoneFeedEntry[];
  readonly handled: readonly PhoneFeedEntry[];
  readonly unreads: number;
  readonly needing: number;
  readonly held: number;
  readonly standing: HeldStanding;
  readonly inbox: HeldStanding;
  readonly retry: () => void;
  readonly retryThreads: (() => void) | undefined;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
  readonly retryOlder: (() => void) | undefined;
}

interface FeedScope {
  readonly failures: boolean;
  readonly agent: string | undefined;
}

const TAB_BADGE_SCOPE: FeedScope = { failures: false, agent: undefined };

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

function useFeedEntries(scope: FeedScope): FeedEntriesRead {
  const { agent } = scope;
  const failures = scope.failures && agent === undefined;

  const reach = useMemo(
    (): InboxReach =>
      agent === undefined ? INBOX_WHOLE : { kind: INBOX_REACH.AGENT, agentId: agent },
    [agent],
  );

  const { groups: reached, read, chosen } = useChosenInbox(reach);

  const groups = useMemo(
    () => (agent === undefined ? reached : agentInboxGroups(reached, agent)),
    [reached, agent],
  );

  const workspaceId = chosen?.id;
  const scoped = useAgentRow(agent);

  const threadsOn =
    agent === undefined || scoped === undefined || scoped.kind === AGENT_KIND.MANAGER;

  const managerThreads = useManagerThreads(threadsOn);
  const threads = threadsOn ? managerThreads.standing : HELD_STANDING.LIVE;
  const managers = useWorkspaceManagers(workspaceId);
  const paged = useManagerThreadsPaged(threadsOn ? managerThreads.page : undefined);
  const { onAtEnd, retryOlder } = paged;
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const now = useMinute();

  const agents = useAgentWindow(
    !failures || readerId === undefined
      ? undefined
      : { kind: AGENT_WINDOW.WORKING_FOR_MEMBER, workspaceId, userId: readerId },
  );

  const workspaceThreads = useMemo(() => {
    if (agent !== undefined) return paged.threads;
    const ids = new Set(managers.map((manager) => manager.id));

    return paged.threads.filter((thread) => ids.has(thread.agentId));
  }, [paged.threads, managers, agent]);

  const entries = useMemo(
    () =>
      inboxFeedEntries({
        groups,
        threads: workspaceThreads,
        agents: failures ? agents : NO_THREADS,
        readerId,
        now,
        managerId: agent,
      }),
    [failures, groups, workspaceThreads, agents, readerId, now, agent],
  );

  const kept = useEntriesKept(entries);
  const retryThreads = managerThreads.retry;

  return useMemo(
    () => ({
      entries: kept,
      groupsRead: read,
      threads,
      retryThreads,
      readerId,
      workspaceId,
      onAtEnd,
      retryOlder,
    }),
    [kept, read, threads, retryThreads, readerId, workspaceId, onAtEnd, retryOlder],
  );
}

export function useEntriesKept(entries: readonly PhoneFeedEntry[]): readonly PhoneFeedEntry[] {
  const [held, setHeld] = useState({ from: entries, kept: entries });

  if (held.from === entries) return held.kept;
  const kept = feedEntriesKept(held.kept, entries);
  setHeld({ from: entries, kept });

  return kept;
}

const SharedFeed = createContext<FeedEntriesRead | undefined>(undefined);

export function InboxFeedProvider({ children }: { readonly children: ReactNode }) {
  return <SharedFeed value={useFeedEntries(TAB_BADGE_SCOPE)}>{children}</SharedFeed>;
}

function useSharedFeed(): FeedEntriesRead {
  const shared = useContext(SharedFeed);

  if (shared === undefined) throw new Error("The Inbox feed is read outside InboxFeedProvider.");

  return shared;
}

export interface InboxFeedRead {
  readonly standing: HeldStanding;
  readonly retry: () => void;
  readonly retryThreads: (() => void) | undefined;
}

interface InboxNeedsYouRead {
  readonly entries: readonly PhoneFeedEntry[];
  readonly landed: boolean;
  readonly read: InboxFeedRead;
}

export function useInboxItemsRetry(inbox: HeldStanding): (() => Promise<void>) | undefined {
  const acts = useHostActs();

  const retry = useCallback(async () => {
    try {
      await acts[ACT_KIND.AGENTS_INBOX_ITEMS_RETRY]();
    } catch (cause) {
      console.error("The Inbox was not read again.", cause);
    }
  }, [acts]);

  return inbox === HELD_STANDING.NEVER_FAILED ? retry : undefined;
}

function useInboxRetry(
  inbox: HeldStanding,
  threads: HeldStanding,
  retryThreads: () => void,
): () => void {
  const retryItems = useInboxItemsRetry(inbox);

  return useCallback(() => {
    if (threads === HELD_STANDING.NEVER_FAILED) retryThreads();
    void retryItems?.();
  }, [threads, retryThreads, retryItems]);
}

export function useInboxNeedsYou(): InboxNeedsYouRead {
  const { entries, groupsRead, threads, retryThreads } = useSharedFeed();
  const inbox = useInboxStanding(groupsRead);
  const landed = standingHolds(inbox) && threads !== HELD_STANDING.NEVER;
  const { list, threadsFailed } = inboxFeedStanding(inbox, threads);
  const retry = useInboxRetry(inbox, threads, retryThreads);

  const read = useMemo(
    () => ({ standing: list, retry, retryThreads: threadsFailed ? retryThreads : undefined }),
    [list, retry, threadsFailed, retryThreads],
  );

  return useMemo(() => ({ entries, landed, read }), [entries, landed, read]);
}

export function useAgentInboxStanding(agent: string): {
  readonly read: boolean;
  readonly holds: boolean;
} {
  const { entries, groupsRead, threads } = useFeedEntries({ failures: false, agent });
  const read = groupsRead && standingHolds(threads);

  return useMemo(() => ({ read, holds: entries.length > 0 }), [read, entries]);
}

export function useCatchUpCount(): number | undefined {
  const { entries, groupsRead, threads, readerId } = useSharedFeed();
  const inbox = useInboxStanding(groupsRead);
  const landed = groupsRead && standingHolds(inbox) && standingHolds(threads);
  const now = useMinute();

  return useMemo(
    () => (landed ? catchUpAsks(entries, readerId, now).length : undefined),
    [landed, entries, readerId, now],
  );
}

export function useManagerInboxLine(managerId: string): AgentThreadsLine | undefined {
  const { entries, readerId } = useSharedFeed();
  const now = useMinute();

  return useMemo(
    () => managerInboxLine(entries, managerId, readerId, now),
    [entries, managerId, readerId, now],
  );
}

interface FeedStands {
  readonly away: boolean;
  readonly landed: boolean;
}

interface HeldFeed extends FeedStands {
  readonly entries: readonly PhoneFeedEntry[];
  readonly ordered: FeedOrdered<PhoneFeedEntry>;
  readonly laidOut: FeedLaidOut<PhoneFeedEntry>;
  readonly kept: FeedLaid;
}

function heldFeed(
  was: HeldFeed | undefined,
  entries: readonly PhoneFeedEntry[],
  stands: FeedStands,
  settled: (entry: PhoneFeedEntry) => boolean,
): HeldFeed {
  const ordered = feedOrder(was?.ordered.order, entries);
  const returned = was?.away === true && !stands.away;
  const from = was === undefined || returned ? FEED_NOTHING_LAID : was.kept;
  const laidOut = feedLay(ordered.entries, from, undefined, settled);
  const kept = stands.landed ? laidOut.laid : from;

  return { ...stands, entries, ordered, laidOut, kept };
}

export function useInboxFeed(agent?: string): InboxFeedShown {
  const {
    entries,
    groupsRead: read,
    threads,
    retryThreads,
    readerId,
    workspaceId,
    onAtEnd,
    retryOlder,
  } = useFeedEntries({ failures: true, agent });

  const inbox = useInboxStanding(read);
  const { list: drawnFrom, threadsFailed } = inboxFeedStanding(inbox, threads);
  const retry = useInboxRetry(inbox, threads, retryThreads);

  const away = useAwayFromFront();
  const now = useMinute();
  const landed = read && threads !== HELD_STANDING.NEVER;

  const [held, setHeld] = useState<HeldFeed>(() =>
    heldFeed(undefined, entries, { away, landed }, (entry) =>
      feedEntryHandled(entry, readerId, now),
    ),
  );

  let standing = held;

  if (standing.entries !== entries || standing.away !== away || standing.landed !== landed) {
    standing = heldFeed(standing, entries, { away, landed }, (entry) =>
      feedEntryHandled(entry, readerId, now),
    );
    setHeld(standing);
  }

  const { ordered, laidOut } = standing;

  return useMemo(
    () => ({
      entries: [...laidOut.needsYou, ...laidOut.fresh, ...laidOut.earlier, ...laidOut.handled],
      needsYou: laidOut.needsYou,
      fresh: laidOut.fresh,
      earlier: laidOut.earlier,
      handled: laidOut.handled,
      unreads: feedUnreadCount(ordered.entries),
      needing: feedNeedsYouCount(ordered.entries),
      held: ordered.entries.length,
      standing: drawnFrom,
      inbox,
      retry,
      retryThreads: threadsFailed ? retryThreads : undefined,
      readerId,
      workspaceId,
      onAtEnd,
      retryOlder,
    }),
    [
      ordered,
      laidOut,
      drawnFrom,
      threadsFailed,
      inbox,
      retry,
      retryThreads,
      readerId,
      workspaceId,
      onAtEnd,
      retryOlder,
    ],
  );
}
