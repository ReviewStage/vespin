import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItem } from "@repo/features/inbox-wire";
import { type EntityPool, ephemeral, NOT_KEPT } from "@repo/sync";
import { Context, Effect, Queue, type Scope, Stream } from "effect";
import type { AppInboxItems } from "./app-state.js";
import { INBOX_THREAD, placedRow } from "./inbox-collections.js";
import { INBOX_MESSAGE, threadMessagesOf } from "./inbox-messages.js";
import { KEPT_LIST } from "./kept-lists.js";
import { type KeptWords, messageWordsOf } from "./kept-words.js";

export interface FixtureKeptInboxSeam {
  readonly holder: string;
  readonly answers: Stream.Stream<AppInboxItems>;
}

export interface FixtureKeptInboxChannel {
  readonly seam: FixtureKeptInboxSeam;
  readonly offer: (items: AppInboxItems) => void;
}

export class FixtureKeptInbox extends Context.Service<FixtureKeptInbox, FixtureKeptInboxSeam>()(
  "@repo/host/FixtureKeptInbox",
) {}

interface PlacedItem {
  readonly item: InboxItem;
  readonly taskId: string | null;
}

function placedOf(items: AppInboxItems): readonly PlacedItem[] {
  const onTasks = Object.entries(items[INBOX_SCOPE_KIND.TASK]).flatMap(([taskId, held]) =>
    held.map((item) => ({ item, taskId })),
  );

  const onAgents = Object.values(items.agents ?? {}).flatMap((held) =>
    held.map((item) => ({ item, taskId: null })),
  );

  const byId = new Map<string, PlacedItem>();

  for (const placed of [...onTasks, ...onAgents]) {
    if (!byId.has(placed.item.id)) byId.set(placed.item.id, placed);
  }

  return [...byId.values()];
}

function wordsKept(write: () => Promise<void>): Effect.Effect<void> {
  return Effect.tryPromise({ try: write, catch: (cause) => cause }).pipe(
    Effect.catch(() => Effect.void),
  );
}

export function followFixtureKeptInbox(
  pool: EntityPool,
  words: KeptWords,
  answers: Stream.Stream<AppInboxItems>,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    const threads = yield* pool.stand(INBOX_THREAD, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: KEPT_LIST.INBOX,
      owns: true,
    });

    const messages = yield* pool.stand(INBOX_MESSAGE, {
      kept: ephemeral(NOT_KEPT.KIND),
      owns: true,
      redraw: () => Effect.void,
      confirmation: () => undefined,
    });

    yield* Stream.runForEach(Stream.changes(answers), (items) =>
      Effect.gen(function* () {
        const placed = placedOf(items);
        yield* messages.answer(placed.flatMap(({ item }) => threadMessagesOf(item)));
        yield* wordsKept(() => words.replaced(placed.flatMap(({ item }) => messageWordsOf(item))));
        yield* threads.answer(
          placed.map(({ item, taskId }) => placedRow(item, taskId)),
          { cursor: {} },
        );
      }),
    );
  });
}

export function fixtureKeptInboxChannel(holder: string, held: boolean): FixtureKeptInboxChannel {
  let latest: AppInboxItems | undefined;
  const hearers = new Set<(items: AppInboxItems) => void>();

  const answers = Stream.callback<AppInboxItems>(
    (queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const heard = (items: AppInboxItems) => {
            Queue.offerUnsafe(queue, items);
          };

          if (latest !== undefined) heard(latest);
          hearers.add(heard);

          return heard;
        }),
        (heard) => Effect.sync(() => hearers.delete(heard)),
      ),
    { bufferSize: 1, strategy: "sliding" },
  );

  return {
    seam: { holder, answers: held ? Stream.never : answers },
    offer: (items) => {
      if (items === latest) return;
      latest = items;

      for (const heard of hearers) heard(items);
    },
  };
}
