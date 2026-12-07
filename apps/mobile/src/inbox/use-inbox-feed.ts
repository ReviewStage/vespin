import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  FEED_NOTHING_LAID,
  FEED_VIEW,
  type FeedEntry,
  type FeedLaid,
  type FeedLaidOut,
  type FeedOrdered,
  type FeedView,
  feedInboxCount,
  feedLaidRead,
  feedLay,
  feedNeedsYouCount,
  feedOrder,
  feedUnreadCount,
  inboxFeedEntries,
} from "@repo/features/inbox-feed-model";
import { agentInboxGroups, type InboxAnyHolder } from "@repo/features/inbox-list-model";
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
import { useCallback, useMemo, useState } from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { useAwayFromFront } from "../away-from-front.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useAgentRow, useAgentWindow } from "../tasks/task-windows.js";
import { useChosenInbox } from "./inbox-groups.js";
import { useInboxShown } from "./inbox-shown.js";
import { useInboxStanding } from "./inbox-standing.js";
import { useManagerThreads, useManagerThreadsPaged } from "./use-manager-threads.js";

export type PhoneFeedEntry = FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;

const NO_THREADS: readonly never[] = [];

export interface InboxFeedShown {
  readonly entries: readonly PhoneFeedEntry[];
  readonly needsYou: readonly PhoneFeedEntry[];
  readonly fresh: readonly PhoneFeedEntry[];
  readonly unreads: number;
  readonly needing: number;
  readonly counted: number;
  readonly held: number;
  readonly unread: readonly PhoneFeedEntry[];
  readonly standing: HeldStanding;
  readonly inbox: HeldStanding;
  readonly retry: () => void;
  readonly retryThreads: (() => void) | undefined;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
  readonly retryOlder: (() => void) | undefined;
  readonly layRead: () => void;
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
      : { kind: AGENT_WINDOW.STARTED_BY_MEMBER, workspaceId, userId: readerId },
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

  return {
    entries,
    groupsRead: read,
    threads,
    retryThreads: managerThreads.retry,
    readerId,
    workspaceId,
    onAtEnd,
    retryOlder,
  };
}

interface InboxNeedsYouRead {
  readonly entries: readonly PhoneFeedEntry[];
  readonly landed: boolean;
}

export function useInboxNeedsYou(): InboxNeedsYouRead {
  const { entries, groupsRead, threads } = useFeedEntries(TAB_BADGE_SCOPE);
  const inbox = useInboxStanding(groupsRead);
  const landed = standingHolds(inbox) && threads !== HELD_STANDING.NEVER;

  return useMemo(() => ({ entries, landed }), [entries, landed]);
}

export function useInboxTabBadge(): number {
  const { entries } = useFeedEntries(TAB_BADGE_SCOPE);
  const shown = useInboxShown();

  return shown ? feedNeedsYouCount(entries) : 0;
}

interface FeedStands {
  readonly view: FeedView;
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
  laid?: FeedLaid,
): HeldFeed {
  const ordered = feedOrder(was?.ordered.order, entries);
  const returned = was?.away === true && !stands.away;
  const fresh = was === undefined || was.view !== stands.view || returned;
  const from = laid ?? (fresh ? FEED_NOTHING_LAID : was.kept);
  const laidOut = feedLay(ordered.entries, from);
  const kept = stands.landed || laid !== undefined ? laidOut.laid : from;

  return { ...stands, entries, ordered, laidOut, kept };
}

export function useInboxFeed(view: FeedView, agent?: string): InboxFeedShown {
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

  const acts = useHostActs();
  const inbox = useInboxStanding(read);
  const { list: drawnFrom, threadsFailed } = inboxFeedStanding(view, inbox, threads);

  const retry = useCallback(() => {
    if (threads === HELD_STANDING.NEVER_FAILED) retryThreads();

    if (inbox === HELD_STANDING.NEVER_FAILED)
      acts[ACT_KIND.AGENTS_INBOX_ITEMS_RETRY]().catch((cause: unknown) =>
        console.error("The Inbox was not read again.", cause),
      );
  }, [threads, retryThreads, inbox, acts]);

  const away = useAwayFromFront();
  const landed = read && threads !== HELD_STANDING.NEVER;
  const [held, setHeld] = useState<HeldFeed | undefined>(undefined);
  let standing = held;

  if (
    standing === undefined ||
    standing.entries !== entries ||
    standing.view !== view ||
    standing.away !== away ||
    standing.landed !== landed
  ) {
    standing = heldFeed(standing, entries, { view, away, landed });
    setHeld(standing);
  }

  const { ordered, laidOut } = standing;

  const layRead = useCallback(
    () => setHeld((was) => heldFeed(was, entries, { view, away, landed }, feedLaidRead(entries))),
    [entries, view, away, landed],
  );

  return useMemo(
    () => ({
      entries: view === FEED_VIEW.INBOX ? [...laidOut.needsYou, ...laidOut.fresh] : ordered.entries,
      needsYou: laidOut.needsYou,
      fresh: laidOut.fresh,
      unreads: feedUnreadCount(ordered.entries),
      needing: feedNeedsYouCount(ordered.entries),
      counted: feedInboxCount(ordered.entries),
      held: ordered.entries.length,
      unread: ordered.entries.filter((entry) => entry.unread),
      standing: drawnFrom,
      inbox,
      retry,
      retryThreads: threadsFailed ? retryThreads : undefined,
      readerId,
      workspaceId,
      onAtEnd,
      retryOlder,
      layRead,
    }),
    [
      view,
      ordered,
      laidOut,
      layRead,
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
