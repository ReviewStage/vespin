import { expect, it } from "@effect/vitest";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  type LinkedMessageKey,
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
} from "@repo/features/message-preview-wire";
import { type MessageQuotesHolder, messageQuoteOf } from "@repo/features/message-quotes-live";
import { entityPool } from "@repo/sync";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import type { AppPoolRows } from "./app-state.js";
import { messageQuotesKeyOf, POOL_INDEX, POOL_KIND } from "./pool-rows.js";
import { heldPoolRows } from "./pool-rows-read.js";

const USER = "user-dana";

const HOLDER = { agentId: "agent-manager", messageId: "message/holder" };

const KEY = messageQuotesKeyOf(HOLDER);

const LINKED = { agentId: "agent-builder", messageId: "message-linked" };

function previewOf(text: string): MessagePreview {
  return {
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorName: "Builder",
    at: 0,
    sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
    sourceName: "Builder",
    text,
  };
}

function holding(text: string): MessageQuotesHolder {
  return {
    holderMessageId: HOLDER.messageId,
    quotes: [{ ...LINKED, preview: previewOf(text) }],
  };
}

function sealed(
  rows: readonly object[],
  sync: { readonly past?: string; readonly next: string },
  gone: readonly string[] = [],
) {
  return {
    url: LIVE_POLL_URL,
    queries: {
      holders: {
        capability: LIVE_POLL_URL,
        queryFingerprint: LIVE_POLL_URL,
        expiresAt: 0,
        rows,
        sync,
        gone,
      },
    },
  };
}

function followed(
  answerOf: (
    sync: string,
  ) =>
    | ReturnType<typeof sealed>
    | { readonly failure: string; readonly cause?: FailureFacts }
    | undefined,
) {
  return Effect.gen(function* () {
    const pool = yield* entityPool();
    const told: AppPoolRows[] = [];
    const asked: LinkedMessageKey[] = [];

    const quotes = yield* heldPoolRows({
      pool,
      quotes: {
        seal: (holder, _poll, _userId, _after, sync) => {
          asked.push(holder);
          const answer = answerOf(sync);

          return answer === undefined ? Effect.never : Effect.succeed(answer);
        },
        accountId: () => USER,
        gate: () => true,
      },
      accountId: () => USER,
      gate: () => true,
      tell: (held) => {
        told.push(held);
      },
    });

    yield* quotes.open;
    yield* quotes.hold(KEY);
    yield* TestClock.adjust("5 seconds");

    const reads = told.flatMap((held) => {
      const read = held[POOL_KIND.MESSAGE_QUOTES]?.[POOL_INDEX.HOLDER]?.[KEY.value];

      return read === undefined ? [] : [read];
    });

    return { asked, reads };
  });
}

it.effect("a copy kept again replaces the one drawn, and a holder gone takes its copies away", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const answers = new Map([
        ["", sealed([holding("First")], { next: "1" })],
        ["1", sealed([holding("Second")], { past: "1", next: "2" })],
        ["2", sealed([], { past: "2", next: "3" }, [HOLDER.messageId])],
      ]);

      const { asked, reads } = yield* followed((sync) => answers.get(sync));

      expect(asked[0]).toEqual(HOLDER);

      const texts = reads.flatMap(({ rows }) => {
        if (rows === undefined) return [];
        // SAFETY: the read's place in the slice is the messageQuotes kind's, which holds only its rows.
        const holders = rows as readonly MessageQuotesHolder[];

        return [messageQuoteOf(holders, LINKED)?.text];
      });

      expect(texts).toEqual(["First", "Second", undefined]);
    }),
  ),
);

it.effect("a whole answer without the holder drops the copies drawn before it", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const answers = new Map([
        ["", sealed([holding("First")], { next: "1" })],
        ["1", sealed([], { next: "2" })],
      ]);

      const { reads } = yield* followed((sync) => answers.get(sync));

      expect(reads.at(-1)?.rows).toEqual([]);
    }),
  ),
);

it.effect("a holder the reader cannot open is refused, with no copies", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { reads } = yield* followed(() => ({ failure: AGENT_CALL_FAILURE.NOT_FOUND }));

      expect(reads.at(-1)).toMatchObject({ failed: true });
      expect(reads.at(-1)?.rows).toBeUndefined();
    }),
  ),
);

it.effect("a read that could not be answered says why", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const cause: FailureFacts = { _tag: FAILURE_FACT.LIVE_BROKEN, reason: "the service is down" };

      const { reads } = yield* followed(() => ({
        failure: AGENT_CALL_FAILURE.UPSTREAM_ERROR,
        cause,
      }));

      expect(reads.at(-1)).toMatchObject({ failed: true, cause });
    }),
  ),
);

it.effect("another account signed in to the same host draws none of the first's copies", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const pool = yield* entityPool();
      const askedAs: string[] = [];
      let account = USER;
      let told: AppPoolRows = {};

      const quotes = yield* heldPoolRows({
        pool,
        quotes: {
          seal: (_holder, poll, userId) => {
            askedAs.push(userId);

            if (userId !== USER) return Effect.succeed({ failure: AGENT_CALL_FAILURE.NOT_FOUND });

            return poll ? Effect.never : Effect.succeed(sealed([holding("First")], { next: "1" }));
          },
          accountId: () => account,
          gate: () => true,
        },
        accountId: () => account,
        gate: () => true,
        tell: (held) => {
          told = held;
        },
      });

      const drawn = () => told[POOL_KIND.MESSAGE_QUOTES]?.[POOL_INDEX.HOLDER]?.[KEY.value];

      yield* quotes.open;
      yield* quotes.hold(KEY);
      yield* TestClock.adjust("5 seconds");
      expect(drawn()?.rows).toHaveLength(1);

      yield* quotes.end;
      expect(drawn()).toBeUndefined();

      account = "user-eli";
      askedAs.length = 0;
      yield* quotes.open;
      yield* TestClock.adjust("5 seconds");

      expect(new Set(askedAs)).toEqual(new Set(["user-eli"]));
      expect(drawn()?.failed).toBe(true);
      expect(drawn()?.rows).toBeUndefined();
    }),
  ),
);
