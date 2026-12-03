import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import {
  INBOX_MESSAGE_AUTHOR,
  type InboxMessage,
  inboxThreadOlderSlidOn,
} from "@repo/features/inbox-wire";
import { Effect } from "effect";
import type { AppInboxThreadsOlder } from "./app-state.js";
import { heldThreadsOlder, InboxThreadOlderKey, withThreadPage } from "./inbox-thread-older.js";
import { heldInMemory, settled } from "./testing/agents-subject.js";

const ON = "workspace-on";
const OFF = "workspace-off";
const ITEM = "6f1c2a4e-1b9d-4c7e-9a52-3d8e0f4b7c11";

function said(createdAt: number): InboxMessage {
  return {
    id: `00000000-0000-4000-8000-${String(createdAt).padStart(12, "0")}`,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: `Said at ${createdAt}`,
    createdAt,
  };
}

/** The run start the first page is read below. */
const START = said(51).id;

it.effect(
  "a thread's earlier pages read in one launch are drawn at once as the next holds them, only where Instant surfaces is on in its workspace",
  () =>
    Effect.gen(function* () {
      const held = heldInMemory();
      const instantIn = (workspaceId: string) => workspaceId === ON;
      const page = { messages: [said(5), said(6)], older: true };

      const keys = [ON, OFF].map(
        (workspaceId) => new InboxThreadOlderKey({ workspaceId, itemId: ITEM }),
      );

      // Note that each launch's holds are let go with it, which keeps what each read last.
      yield* Effect.scoped(
        Effect.gen(function* () {
          const threads = yield* heldThreadsOlder({
            gate: () => true,
            instantIn,
            held,
            tell: () => {},
          });

          for (const key of keys) {
            yield* threads.hold(key);
            yield* settled;
            threads.paged(key, (rows) => withThreadPage(rows, { before: START }, page));
          }
        }),
      );

      let told: AppInboxThreadsOlder = {};

      yield* Effect.scoped(
        Effect.gen(function* () {
          const threads = yield* heldThreadsOlder({
            gate: () => true,
            instantIn,
            held,
            tell: (slice) => {
              told = slice;
            },
          });

          for (const key of keys) yield* threads.hold(key);
          yield* settled;

          assert.deepEqual(told[ON]?.[ITEM]?.rows, {
            top: START,
            messages: [said(5), said(6)],
            next: said(5).id,
          });
          assert.deepEqual(told[OFF]?.[ITEM]?.rows, { messages: [] });
        }),
      );
    }),
);

it.effect(
  "a page read as a reply slides the run lands below the pages, a late copy of it lays nothing, and a thread no page was read of keeps nothing",
  () =>
    Effect.gen(function* () {
      const held = heldInMemory();
      const key = new InboxThreadOlderKey({ workspaceId: ON, itemId: ITEM });
      const short = new InboxThreadOlderKey({ workspaceId: ON, itemId: said(2).id });
      let told: AppInboxThreadsOlder = {};

      yield* Effect.scoped(
        Effect.gen(function* () {
          const threads = yield* heldThreadsOlder({
            gate: () => true,
            instantIn: () => true,
            held,
            tell: (slice) => {
              told = slice;
            },
          });

          yield* threads.hold(key);
          yield* threads.hold(short);
          yield* settled;
          const second = { messages: [said(3), said(4)], older: true };
          const read = { before: said(5).id, continues: START };
          threads.paged(key, (rows) =>
            withThreadPage(rows, { before: START }, { messages: [said(5), said(6)], older: true }),
          );
          // Note that a reply slides the run past 51 while the second page is read.
          threads.paged(key, (rows) =>
            inboxThreadOlderSlidOn(rows, { from: START, top: said(52).id, messages: [said(51)] }),
          );
          threads.paged(key, (rows) => withThreadPage(rows, read, second));
          threads.paged(key, (rows) => withThreadPage(rows, read, second));

          assert.deepEqual(told[ON]?.[ITEM]?.rows, {
            top: said(52).id,
            messages: [said(3), said(4), said(5), said(6), said(51)],
            next: said(3).id,
          });
        }),
      );

      assert.equal(held.json("inbox-thread-older", said(2).id), undefined);
    }),
);
