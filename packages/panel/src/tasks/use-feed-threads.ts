import {
  MANAGER_THREAD_REPLIES_SHOWN,
  type ManagerThreadMessage,
  type ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { chatMessageOfRow } from "@repo/features/messages-live";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows, UNSEQUENCED } from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { managerThreadsQuery, useHeld } from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import { useAgentsPending, useManagerWorkspaces } from "../task-list-collections.js";
import { useMessagesFromDevice } from "./thread-rows.js";

type DrawnThread = PoolKindRows[typeof POOL_KIND.MANAGER_THREAD];

type DrawnMessage = DrawnThread["root"];

const NO_THREADS: readonly ManagerThreadView[] = [];

const NO_AGENT_IDS: readonly string[] = [];

export interface FeedThreads {
  readonly threads: readonly ManagerThreadView[];
  readonly pending: boolean;
  readonly older: (() => void) | undefined;
  readonly olderFailed: boolean;
  readonly fromDevice: boolean;
}

interface ThreadsRead {
  readonly every: readonly ManagerThreadView[];
  readonly pending: boolean;
  readonly older: (() => void) | undefined;
  readonly olderFailed: boolean;
}

function threadMessageOf(row: DrawnMessage, agentId: string): ManagerThreadMessage {
  return { ...chatMessageOfRow(row), agentId };
}

function sendingStill(reply: DrawnMessage): boolean {
  return (
    reply.seq === UNSEQUENCED && (reply.refused === undefined || !("failure" in reply.refused))
  );
}

function threadViewOf(drawn: DrawnThread): ManagerThreadView {
  const { id: _id, rootMessageId: _rootMessageId, root, replies, ...row } = drawn;

  const landed = replies
    .filter((reply) => reply.seq !== UNSEQUENCED)
    .map((reply) => threadMessageOf(reply, row.agentId));

  const latest = Math.max(0, landed.length - MANAGER_THREAD_REPLIES_SHOWN);
  const sentAt = replies.flatMap((reply) => (sendingStill(reply) ? [reply.createdAt] : []));

  return {
    ...row,
    lastActivityAt: Math.max(row.lastActivityAt, ...sentAt),
    root: threadMessageOf(root, row.agentId),
    replies: landed.slice(latest),
    askedEarlier: landed.slice(0, latest),
  };
}

function useDeviceThreads(readerId: string | undefined): ThreadsRead {
  const window = usePoolRows(POOL_KIND.MANAGER_THREAD, POOL_INDEX.WHOLE, readerId);
  const rows = window.status === WINDOW_READ.ROWS ? window.rows : undefined;
  const every = useMemo(() => rows?.map(threadViewOf) ?? NO_THREADS, [rows]);
  const [ended, setEnded] = useState(false);

  const {
    mutate: readEarlier,
    isError,
    isPending,
  } = useMutation(actMutation(ACT_KIND.POOL_ROWS_OLDER));

  const older = useCallback(() => {
    if (readerId === undefined || isPending) return;
    readEarlier(
      { kind: POOL_KIND.MANAGER_THREAD, index: POOL_INDEX.WHOLE, value: readerId },
      { onSuccess: (answer) => setEnded("more" in answer && !answer.more) },
    );
  }, [readEarlier, readerId, isPending]);

  return {
    every,
    pending: window.status === WINDOW_READ.READING,
    older: ended || rows === undefined ? undefined : older,
    olderFailed: isError,
  };
}

function useServiceThreads(readerId: string | undefined): ThreadsRead {
  const held = useHeld(managerThreadsQuery(readerId));
  const page = heldValue(held);
  const before = page?.before;
  const asked = useRef<number | undefined>(undefined);
  const latest = useRef<number | undefined>(undefined);
  const [failedAt, setFailedAt] = useState<number | undefined>(undefined);

  const { mutate: readOlder } = useMutation({
    ...actMutation(ACT_KIND.AGENTS_MANAGER_THREADS_OLDER),
    onSettled: (answer, _error, variables) => {
      if (variables.before !== latest.current) return;
      const failed = answer === undefined || "failure" in answer;

      if (failed) asked.current = undefined;
      setFailedAt(failed ? variables.before : undefined);
    },
  });

  const readBefore = useCallback(() => {
    if (before === undefined || asked.current === before) return;
    asked.current = before;
    latest.current = before;
    readOlder({ before });
  }, [before, readOlder]);

  return {
    every: page?.threads ?? NO_THREADS,
    pending: held.standing === HELD_STANDING.NEVER,
    older: before === undefined ? undefined : readBefore,
    olderFailed: before !== undefined && failedAt === before,
  };
}

export function useFeedThreads(
  readerId: string | undefined,
  workspaceId: string | undefined,
): FeedThreads {
  const fromDevice = useMessagesFromDevice();
  const device = useDeviceThreads(fromDevice ? readerId : undefined);
  const service = useServiceThreads(fromDevice ? undefined : readerId);
  const { every, pending: reading, older, olderFailed } = fromDevice ? device : service;
  const managerWorkspaces = useManagerWorkspaces();

  const unplaced = useMemo(
    () =>
      workspaceId === undefined
        ? NO_AGENT_IDS
        : every.flatMap((thread) =>
            managerWorkspaces.has(thread.agentId) ? [] : [thread.agentId],
          ),
    [every, managerWorkspaces, workspaceId],
  );

  const placing = useAgentsPending(unplaced);

  const threads = useMemo(
    () =>
      workspaceId === undefined
        ? every
        : every.filter((thread) => managerWorkspaces.get(thread.agentId) === workspaceId),
    [every, managerWorkspaces, workspaceId],
  );

  return { threads, pending: reading || placing, older, olderFailed, fromDevice };
}
