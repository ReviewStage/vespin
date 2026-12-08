import { HOSTED_API_ERROR } from "@repo/features";
import type { TranscriptHead } from "@repo/features/agent-transcript-live";
import type { AgentOlderAnswer } from "@repo/features/agent-wire";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import {
  keptWindowMessages,
  type TranscriptWindowPartRow,
  type TranscriptWindowRow,
} from "@repo/features/transcript-window";
import { MESSAGE_ROLE } from "@repo/wire";
import { Deferred, Effect } from "effect";
import type { LiveFailure } from "../live-follow.js";
import type { TurnsAnswer, TurnsSeal } from "../turns-pool.js";

interface PageKey {
  readonly agentId: string;
}

const WINDOW = 100;

const PAGE = 50;

export function windowRow(agentId: string, seq: number, partCount = 1): TranscriptWindowRow {
  return {
    id: `${agentId}-${seq}`,
    seq,
    clientId: `${agentId}-${seq}`,
    role: MESSAGE_ROLE.ASSISTANT,
    partCount,
    metadata: null,
    placedAt: seq,
    finishedAt: null,
    sender: null,
    senderName: null,
    senderModel: null,
    memberId: null,
    memberName: null,
    agentId: null,
    agentTaskId: null,
    journalId: null,
    afterStep: null,
    turnStartedAt: null,
    turnStatus: null,
    turnModel: null,
    turnEffort: null,
    turnUsage: null,
    turnFailure: null,
    turnFastRefused: null,
  };
}

function partRow(messageId: string): TranscriptWindowPartRow {
  return {
    messageId,
    index: 0,
    part: { type: "text", text: messageId },
    cutField: null,
    bytes: null,
    head: null,
    tail: null,
  };
}

function query(
  rows: readonly unknown[],
  digest: string,
  cursor: NonNullable<SealedLiveQueryWire["cursor"]>,
) {
  return {
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: 0,
    digest,
    rows,
    cursor,
  };
}

interface Served {
  readonly row: TranscriptWindowRow;
  readonly revision: number;
}

export function transcriptRead() {
  const served = new Map<string, readonly Served[]>();
  const rewound = new Set<string>();
  const refused = new Set<string>();
  const refusedCalls = new Set<string>();
  const asked: string[] = [];
  const versions = new Map<string, number>();
  let moved = Deferred.makeUnsafe<void>();
  const versionOf = (agentId: string) => String(versions.get(agentId) ?? 0);

  const wake = (agentId: string) => {
    versions.set(agentId, (versions.get(agentId) ?? 0) + 1);
    Deferred.doneUnsafe(moved, Effect.void);
    moved = Deferred.makeUnsafe<void>();
  };

  const turned = new Map<string, readonly string[]>();
  const heads = new Map<string, TranscriptHead>();

  const turnsOf = (agentId: string) => {
    return (turned.get(agentId) ?? []).map((status) => ({
      status,
      rows: 1,
      stopped: 0,
      changedAt: 0,
    }));
  };

  const answer = (
    agentId: string,
    cursor: string,
    callId: string | undefined,
  ): TurnsAnswer | LiveFailure => {
    if (refused.has(agentId) || (callId !== undefined && refusedCalls.has(callId))) {
      return { failure: HOSTED_API_ERROR.NOT_FOUND, gone: true };
    }

    const [seq = 0, revision = 0] = cursor.split(":").map(Number);
    const rows = served.get(agentId) ?? [];
    const whole = rewound.delete(agentId);
    const top = Math.max(0, ...rows.map(({ row }) => row.seq));
    const newest = Math.max(0, ...rows.map((each) => each.revision));

    const window = rows
      .filter((each) => whole || each.row.seq > seq || each.revision > revision)
      .map(({ row }) => row)
      .toSorted((one, other) => other.seq - one.seq)
      .slice(0, WINDOW);

    const parts = window.map((row) => partRow(row.id));
    const at = { next: `${top}:${newest}`, ...(whole ? undefined : { past: cursor }) };
    const digest = versionOf(agentId);
    const head = heads.get(agentId);

    return {
      ...(head === undefined ? undefined : { head }),
      url: LIVE_POLL_URL,
      queries: {
        messages: { capability: LIVE_POLL_URL, queryFingerprint: LIVE_POLL_URL, expiresAt: 0 },
        window: query(window, digest, at),
        windowParts: query(parts, digest, at),
        turns: query(turnsOf(agentId), digest, at),
        conversation: query([], digest, at),
        agent: query([], digest, at),
        workers: query([], digest, at),
      },
    };
  };

  const seal = ({
    key,
    poll,
    after,
    cursor,
  }: TurnsSeal): Effect.Effect<TurnsAnswer | LiveFailure> =>
    Effect.suspend(() => {
      if (!poll) asked.push(cursor);

      if (
        poll &&
        after !== undefined &&
        after.split(",").every((each) => each === versionOf(key.agentId))
      ) {
        return Effect.andThen(Deferred.await(moved), seal({ key, poll, after, cursor }));
      }

      return Effect.succeed(answer(key.agentId, cursor, key.callId));
    });

  const pages: string[] = [];
  const unreadable = new Set<string>();
  let held: Deferred.Deferred<void> | undefined;

  const paged = (agentId: string, from: string): AgentOlderAnswer | LiveFailure => {
    if (refused.has(agentId)) return { failure: HOSTED_API_ERROR.NOT_FOUND, gone: true };

    if (unreadable.has(agentId)) return { messages: [], before: String(Number(from) - 1) };

    const below = (served.get(agentId) ?? [])
      .map(({ row }) => row)
      .filter((row) => row.seq < Number(from))
      .toSorted((one, other) => other.seq - one.seq);

    const page = below.slice(0, PAGE);

    const messages = keptWindowMessages()(
      page,
      page.map((row) => partRow(row.id)),
    );

    const lowest = page.at(-1);

    return below.length > PAGE && lowest !== undefined
      ? { messages, before: String(lowest.seq) }
      : { messages };
  };

  const before = (
    { agentId }: PageKey,
    from: string,
  ): Effect.Effect<AgentOlderAnswer | LiveFailure> =>
    Effect.suspend(() => {
      pages.push(from);
      const answered = paged(agentId, from);

      return held === undefined
        ? Effect.succeed(answered)
        : Effect.as(Deferred.await(held), answered);
    });

  const revised = (agentId: string) =>
    Math.max(0, ...(served.get(agentId) ?? []).map((each) => each.revision));

  return {
    asked,
    pages,
    serve: (agentId: string, rows: readonly TranscriptWindowRow[]) => {
      const held = new Map((served.get(agentId) ?? []).map((each) => [each.row.id, each]));
      let revision = revised(agentId);

      served.set(
        agentId,
        rows.map((row) => {
          const was = held.get(row.id);

          if (was !== undefined) return { ...was, row };
          revision += 1;

          return { row, revision: Math.max(revision, row.seq) };
        }),
      );
      wake(agentId);
    },
    edit: (agentId: string, seq: number) => {
      const revision = revised(agentId) + 1;

      served.set(
        agentId,
        (served.get(agentId) ?? []).map((each) =>
          each.row.seq === seq ? { ...each, revision } : each,
        ),
      );
      wake(agentId);
    },
    rewind: (agentId: string) => {
      rewound.add(agentId);
    },
    unreadable: (agentId: string) => {
      unreadable.add(agentId);
    },
    holdPages: () => {
      const release = Deferred.makeUnsafe<void>();
      held = release;

      return Effect.sync(() => {
        held = undefined;
        Deferred.doneUnsafe(release, Effect.void);
      });
    },
    head: (agentId: string, head: TranscriptHead | undefined) => {
      if (head === undefined) heads.delete(agentId);
      else heads.set(agentId, head);
      wake(agentId);
    },
    turn: (agentId: string, ...statuses: readonly string[]) => {
      turned.set(agentId, statuses.toSorted());
      wake(agentId);
    },
    refuseCall: (callId: string) => {
      refusedCalls.add(callId);
    },
    refuse: (agentId: string) => {
      refused.add(agentId);
      wake(agentId);
    },
    seal,
    before,
  };
}
