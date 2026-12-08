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
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
}

interface ThreadsRead {
  readonly every: readonly ManagerThreadView[];
  readonly pending: boolean;
  readonly older: (() => void) | undefined;
  readonly olderFailed: boolean;
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
}

function threadMessageOf(row: DrawnMessage, agentId: string): ManagerThreadMessage {
  return { ...chatMessageOfRow(row), agentId };
}

function sendingStill(reply: DrawnMessage): boolean {
  return (
    reply.seq === UNSEQUENCED && (reply.refused === undefined || !("failure" in reply.refused))
  );
}

function shownReply(reply: DrawnMessage): boolean {
  return reply.settlesAsk !== true && (reply.itemId === null || reply.answers === null);
}

function keptNone(): boolean {
  return false;
}

export function threadViewOf(
  drawn: DrawnThread,
  kept: (reply: ManagerThreadMessage) => boolean = keptNone,
): ManagerThreadView {
  const { id: _id, rootMessageId: _rootMessageId, root, replies, ...row } = drawn;

  const sequenced = replies.flatMap((reply) =>
    reply.seq === UNSEQUENCED ? [] : [{ reply, message: threadMessageOf(reply, row.agentId) }],
  );

  const landed = sequenced.flatMap(({ reply, message }) => (shownReply(reply) ? [message] : []));
  const latest = new Set(landed.slice(-MANAGER_THREAD_REPLIES_SHOWN));

  const shown = sequenced.flatMap(({ message }) =>
    latest.has(message) || kept(message) ? [message] : [],
  );

  const sentAt = replies.flatMap((reply) => (sendingStill(reply) ? [reply.createdAt] : []));

  return {
    ...row,
    lastActivityAt: Math.max(row.lastActivityAt, ...sentAt),
    root: threadMessageOf(root, row.agentId),
    replies: shown,
    askedEarlier: landed.filter((message) => !latest.has(message) && !kept(message)),
  };
}

function useDeviceThreads(readerId: string | undefined): ThreadsRead {
  const window = usePoolRows(POOL_KIND.MANAGER_THREAD, POOL_INDEX.WHOLE, readerId);
  const rows = window.status === WINDOW_READ.ROWS ? window.rows : undefined;
  const whole = window.status === WINDOW_READ.ROWS && window.settled;
  const every = useMemo(() => rows?.map((row) => threadViewOf(row)) ?? NO_THREADS, [rows]);
  const [endedAt, setEndedAt] = useState<readonly DrawnThread[] | undefined>(undefined);
  const asking = useRef(false);
  const { mutate: readEarlier, isError } = useMutation(actMutation(ACT_KIND.POOL_ROWS_OLDER));

  const older = useCallback(() => {
    if (readerId === undefined || asking.current) return;
    asking.current = true;
    readEarlier(
      { kind: POOL_KIND.MANAGER_THREAD, index: POOL_INDEX.WHOLE, value: readerId },
      {
        onSuccess: (answer) => {
          if ("more" in answer && !answer.more) setEndedAt(rows);
        },
        onSettled: () => {
          asking.current = false;
        },
      },
    );
  }, [readEarlier, readerId, rows]);

  return {
    every,
    pending: window.status === WINDOW_READ.READING || (rows !== undefined && !whole),
    older: !whole || endedAt === rows ? undefined : older,
    olderFailed: isError,
    heldSome: rows !== undefined,
    heldNewest: rows !== undefined,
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
    heldSome: page !== undefined,
    heldNewest: held.standing === HELD_STANDING.LIVE,
  };
}

export function useFeedThreads(
  readerId: string | undefined,
  workspaceId: string | undefined,
): FeedThreads {
  const fromDevice = useMessagesFromDevice();
  const device = useDeviceThreads(fromDevice ? readerId : undefined);
  const service = useServiceThreads(fromDevice ? undefined : readerId);
  const read = fromDevice ? device : service;
  const { every, pending: reading, older, olderFailed, heldSome, heldNewest } = read;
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

  return {
    threads,
    pending: reading || placing,
    older,
    olderFailed,
    fromDevice,
    heldSome,
    heldNewest,
  };
}
