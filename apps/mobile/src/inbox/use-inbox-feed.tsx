import type { ListedAgent } from "@repo/features/agent-wire";
import { agentAsksWaiting, catchUpAsks } from "@repo/features/catch-up-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { type FeedEntry, feedEntriesKept, inboxFeedEntries } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import { selectAccountId } from "@repo/host/app-state-reads";
import {
  HELD_STANDING,
  type HeldStanding,
  inboxFeedStanding,
  standingHolds,
} from "@repo/host/held-read";
import { INBOX_WHOLE } from "@repo/host/inbox-rows";
import { useInboxItemsRetry as useHostInboxItemsRetry } from "@repo/host/react";
import { useMinute } from "@repo/ui-native";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { useAppState } from "../host/use-app-state.js";
import { useChosenInbox } from "./inbox-groups.js";
import { useInboxStanding } from "./inbox-standing.js";
import { useManagerThreads } from "./use-manager-threads.js";

type PhoneFeedEntry = FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>;

const NO_AGENTS: readonly never[] = [];

export interface InboxFeedRead {
  readonly standing: HeldStanding;
  readonly retry: () => void;
  readonly retryThreads: (() => void) | undefined;
}

interface FeedEntriesRead {
  readonly entries: readonly PhoneFeedEntry[];
  readonly groupsRead: boolean;
  readonly threads: HeldStanding;
  readonly retryThreads: () => void;
  readonly readerId: string | undefined;
}

function useFeedEntries(): FeedEntriesRead {
  const { groups, read, chosen } = useChosenInbox(INBOX_WHOLE);
  const { page, standing: threads, retry: retryThreads } = useManagerThreads();
  const managers = useWorkspaceManagers(chosen?.id);
  const readerId = useAppState(selectAccountId);
  const now = useMinute();

  const workspaceThreads = useMemo(() => {
    const ids = new Set(managers.map((manager) => manager.id));

    return page?.threads.filter((thread) => ids.has(thread.agentId)) ?? [];
  }, [page?.threads, managers]);

  const entries = useMemo(
    () => inboxFeedEntries({ groups, threads: workspaceThreads, agents: NO_AGENTS, readerId, now }),
    [groups, workspaceThreads, readerId, now],
  );

  const kept = useEntriesKept(entries);

  return useMemo(
    () => ({ entries: kept, groupsRead: read, threads, retryThreads, readerId }),
    [kept, read, threads, retryThreads, readerId],
  );
}

function useEntriesKept(entries: readonly PhoneFeedEntry[]): readonly PhoneFeedEntry[] {
  const [held, setHeld] = useState({ from: entries, kept: entries });

  if (held.from === entries) return held.kept;
  const kept = feedEntriesKept(held.kept, entries);
  setHeld({ from: entries, kept });

  return kept;
}

const SharedFeed = createContext<FeedEntriesRead | undefined>(undefined);

export function InboxFeedProvider({ children }: { readonly children: ReactNode }) {
  return <SharedFeed value={useFeedEntries()}>{children}</SharedFeed>;
}

function useSharedFeed(): FeedEntriesRead {
  const shared = useContext(SharedFeed);

  if (shared === undefined) throw new Error("The Inbox feed is read outside InboxFeedProvider.");

  return shared;
}

interface InboxNeedsYouRead {
  readonly entries: readonly PhoneFeedEntry[];
  readonly landed: boolean;
  readonly read: InboxFeedRead;
}

export function useInboxItemsRetry(): () => Promise<void> {
  const retryItems = useHostInboxItemsRetry();

  return useCallback(async () => {
    try {
      await retryItems();
    } catch (cause) {
      console.error("The Inbox was not read again.", cause);
    }
  }, [retryItems]);
}

interface FeedReadHeld {
  readonly inbox: HeldStanding;
  readonly read: InboxFeedRead;
}

function useInboxFeedRead({
  groupsRead,
  threads,
  retryThreads,
}: Pick<FeedEntriesRead, "groupsRead" | "threads" | "retryThreads">): FeedReadHeld {
  const inbox = useInboxStanding(groupsRead);
  const { list, threadsFailed } = inboxFeedStanding(inbox, threads);
  const retryItems = useInboxItemsRetry();

  const retry = useCallback(() => {
    if (threads === HELD_STANDING.NEVER_FAILED) retryThreads();

    if (inbox === HELD_STANDING.NEVER_FAILED) void retryItems();
  }, [threads, retryThreads, inbox, retryItems]);

  const read = useMemo(
    () => ({ standing: list, retry, retryThreads: threadsFailed ? retryThreads : undefined }),
    [list, retry, threadsFailed, retryThreads],
  );

  return { inbox, read };
}

export function useInboxNeedsYou(): InboxNeedsYouRead {
  const feed = useSharedFeed();
  const { entries } = feed;
  const { inbox, read } = useInboxFeedRead(feed);
  const landed = standingHolds(inbox) && feed.threads !== HELD_STANDING.NEVER;

  return useMemo(() => ({ entries, landed, read }), [entries, landed, read]);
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

export function useAgentAsksWaiting(agentId: string): number {
  const { entries, readerId } = useSharedFeed();
  const now = useMinute();

  return useMemo(
    () => agentAsksWaiting(entries, agentId, readerId, now),
    [entries, agentId, readerId, now],
  );
}
