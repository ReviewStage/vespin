import { expect, it } from "@effect/vitest";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  AGENT_STATUS,
  type AgentNewestAnswer,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { Effect, Option, Stream, SubscriptionRef } from "effect";
import type { AppTranscript } from "./app-state.js";
import { LIVE_STATE } from "./live-follow.js";
import {
  followTranscript,
  type TranscriptReads,
  type TranscriptState,
  transcriptFollows,
} from "./transcript-follow.js";

const AGENT = "agent-1";

const SAID = { status: AGENT_STATUS.COMPLETED, title: null };

function message(seq: number): AgentTranscriptMessage {
  return { id: `message-${seq}`, seq, role: MESSAGE_ROLE.ASSISTANT, parts: [] };
}

function page(seqs: readonly number[], cursor: string, rewound: number): AgentNewestAnswer {
  return { ...SAID, messages: seqs.map(message), cursor, rewound };
}

function standing(digest: string, seqs: readonly number[], revision: number): TranscriptState {
  return {
    kind: LIVE_STATE.STANDING,
    digest,
    drawn: {
      messages: seqs.map(message),
      lowest: Math.min(...seqs),
      highest: Math.max(...seqs),
      revision,
      awaiting: new Set(),
      queueRevision: undefined,
    },
  };
}

function idsOf(rows: AppTranscript | undefined): readonly string[] {
  return (rows?.messages ?? []).map(({ id }) => id);
}

const followed = (reads: TranscriptReads, state: TranscriptState, kept?: AppTranscript) =>
  Effect.gen(function* () {
    const live = yield* SubscriptionRef.make(state);
    const laid = yield* SubscriptionRef.make(kept);

    const follows = yield* transcriptFollows<string>({
      seal: () => Effect.never,
      accountId: () => undefined,
      borrowed: () => Option.some(Effect.succeed(live)),
    });

    const lay = (rows: AppTranscript) => SubscriptionRef.set(laid, rows);

    yield* Effect.forkScoped(
      followTranscript(follows, AGENT, reads, {
        rows: () => SubscriptionRef.getUnsafe(laid),
        answered: lay,
        redrawn: lay,
      }),
    );

    return {
      live,
      until: (reached: (rows: AppTranscript | undefined) => boolean) =>
        Effect.map(
          Stream.runHead(Stream.filter(SubscriptionRef.changes(laid), reached)),
          Option.getOrUndefined,
        ),
    };
  });

it.effect("a message a rewind removed is drawn again when the live read draws it again", () =>
  Effect.gen(function* () {
    let newest = page([1, 2, 3], "3:3", 0);

    const { live, until } = yield* followed(
      {
        newest: () => Effect.sync(() => newest),
        after: () => Effect.sync(() => ({ ...newest, messages: [] })),
      },
      standing("before", [1, 2, 3], 3),
    );

    yield* until((rows) => rows?.word?.caughtUp === true);

    newest = page([1, 2], "2:4", 1);
    yield* SubscriptionRef.set(live, standing("rewound", [1, 2], 4));
    const rewound = yield* until((rows) => rows?.word?.rewound === 1 && rows.word.caughtUp);
    expect(idsOf(rewound)).toEqual(["message-1", "message-2"]);

    yield* SubscriptionRef.set(live, standing("again", [1, 2, 3], 5));
    const again = yield* until((rows) => idsOf(rows).includes("message-3"));
    expect(idsOf(again)).toEqual(["message-1", "message-2", "message-3"]);
  }),
);

it.effect(
  "a kept transcript whose cursor goes unanswered drops the cursor and keeps its rows",
  () =>
    Effect.gen(function* () {
      const { until } = yield* followed(
        {
          newest: () => Effect.never,
          after: () => Effect.succeed({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
        },
        { kind: LIVE_STATE.WAITING },
        {
          messages: [message(1), message(2)],
          cursor: "2:2",
          word: { ...SAID, caughtUp: false },
          pages: 0,
        },
      );

      const restarted = yield* until((rows) => rows?.cursor === undefined);
      expect(idsOf(restarted)).toEqual(["message-1", "message-2"]);
    }),
);
