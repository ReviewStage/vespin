import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { ManagerChatLine } from "@repo/features/manager-chat-view";
import { READ_MARK } from "@repo/features/read-mark";
import { ACT_KIND } from "@repo/host/acts";
import { Schema } from "effect";
import { useCallback, useMemo } from "react";
import { pressMutation } from "../act-mutations.js";
import { useFeatureFlag } from "../feature-flags.js";
import { useMutationCalls } from "../mutation-calls.js";
import { keptKey, useKeptFollowed } from "../use-kept.js";
import { keptRecord } from "./kept-schema.js";
import { THREAD_MARK_REFUSED } from "./manager-chat-looks.js";
import { threadIn, useReaderThreadsPage } from "./reader-threads.js";

export type ResolvedMarks = Readonly<Record<string, number>>;

const RESOLVED_THREADS = keptKey<ResolvedMarks>(
  "app.resolvedThreads",
  Schema.fromJsonString(keptRecord(Schema.Number)),
);

const NONE_RESOLVED: ResolvedMarks = {};

type ThreadRootMessage = Pick<ManagerChatLiveMessage, "createdAt" | "thread">;

export interface ThreadStanding {
  readonly count: number;
  readonly lastAt: number;
}

export function threadStandingOf(
  root: ThreadRootMessage,
  replies: readonly Pick<ManagerChatLine, "message">[] | undefined,
): ThreadStanding {
  const held = replies ?? [];

  return {
    count: Math.max(root.thread?.count ?? 0, held.length),
    lastAt: Math.max(
      root.createdAt,
      root.thread?.lastAt ?? 0,
      ...held.map(({ message }) => message.createdAt),
    ),
  };
}

export function resolvedSince(
  was: ResolvedMarks = NONE_RESOLVED,
  now: ResolvedMarks = NONE_RESOLVED,
): boolean {
  return Object.entries(now).some(([key, through]) => was[key] !== through);
}

export interface ResolvedThreads {
  readonly marks: ResolvedMarks;
  readonly holds: (root: string, standing: ThreadStanding) => boolean;
  readonly resolve: (root: string, standing: ThreadStanding) => void;
  readonly reopen: (root: string) => void;
}

export function useResolvedThreads(
  agentId: string,
  readerId: string | undefined,
): ResolvedThreads | undefined {
  const offered = useFeatureFlag(FEATURE_FLAG.RESOLVE_MANAGER_THREADS) === true;
  const [marks, , change] = useKeptFollowed(RESOLVED_THREADS, NONE_RESOLVED);

  const { mutate: markThread } = useMutationCalls(
    pressMutation(ACT_KIND.AGENTS_MARK_READ, { words: () => THREAD_MARK_REFUSED }),
  );

  const listed = useReaderThreadsPage(readerId);

  const latestOf = useCallback(
    (root: string, { lastAt }: ThreadStanding) =>
      Math.max(lastAt, threadIn(listed, agentId, root)?.lastActivityAt ?? 0),
    [listed, agentId],
  );

  const holds = useCallback(
    (root: string, standing: ThreadStanding) => {
      const through = marks[`${agentId}/${root}`];

      return through !== undefined && standing.count > 0 && latestOf(root, standing) <= through;
    },
    [agentId, marks, latestOf],
  );

  const resolve = useCallback(
    (root: string, standing: ThreadStanding) => {
      const through = latestOf(root, standing);
      change((held) => ({ ...held, [`${agentId}/${root}`]: through }));
      markThread({ agentId, thread: root, readMark: READ_MARK.READ });
    },
    [agentId, change, markThread, latestOf],
  );

  const reopen = useCallback(
    (root: string) =>
      change((held) =>
        Object.fromEntries(Object.entries(held).filter(([key]) => key !== `${agentId}/${root}`)),
      ),
    [agentId, change],
  );

  return useMemo(
    () => (offered ? { marks, holds, resolve, reopen } : undefined),
    [offered, marks, holds, resolve, reopen],
  );
}
