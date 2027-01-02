import { agentAsksWaiting, catchUpAsks } from "@repo/features/catch-up-model";
import { feedEntriesKept, inboxFeedEntries } from "@repo/features/inbox-feed-model";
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

import { type ReactNode, useCallback, useMemo, useState } from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { useAppState } from "../host/use-app-state.js";
import { useChosenInbox } from "./inbox-groups.js";
import { useInboxStanding } from "./inbox-standing.js";
import {
  type FeedEntriesRead,
  SharedFeedProvider,
  useSharedFeedAnswer,
  useSharedFeedOf,
} from "./shared-feed.js";
import { useManagerThreads } from "./use-manager-threads.js";

type PhoneFeedEntry = FeedEntriesRead["entries"][number];

const NO_AGENTS: readonly never[] = [];

export interface InboxFeedRead {
  readonly standing: HeldStanding;
  readonly retry: () => void;
  readonly retryThreads: (() => void) | undefined;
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

export function InboxFeedProvider({ children }: { readonly children: ReactNode }) {
  return <SharedFeedProvider useFeed={useFeedEntries}>{children}</SharedFeedProvider>;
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
  const entries = useSharedFeedOf((feed) => feed.entries);
  const groupsRead = useSharedFeedOf((feed) => feed.groupsRead);
  const threads = useSharedFeedOf((feed) => feed.threads);
  const retryThreads = useSharedFeedOf((feed) => feed.retryThreads);
  const { inbox, read } = useInboxFeedRead({ groupsRead, threads, retryThreads });
  const landed = standingHolds(inbox) && threads !== HELD_STANDING.NEVER;

  return useMemo(() => ({ entries, landed, read }), [entries, landed, read]);
}

export function useCatchUpCount(): number | undefined {
  const groupsRead = useSharedFeedOf((feed) => feed.groupsRead);
  const threads = useSharedFeedOf((feed) => feed.threads);
  const inbox = useInboxStanding(groupsRead);
  const landed = groupsRead && standingHolds(inbox) && standingHolds(threads);
  const now = useMinute();

  return useSharedFeedAnswer(
    useCallback(
      (entries, readerId) => (landed ? catchUpAsks(entries, readerId, now).length : undefined),
      [landed, now],
    ),
  );
}

export function useAgentAsksWaiting(agentId: string): number {
  const now = useMinute();

  return useSharedFeedAnswer(
    useCallback(
      (entries, readerId) => agentAsksWaiting(entries, agentId, readerId, now),
      [agentId, now],
    ),
  );
}
