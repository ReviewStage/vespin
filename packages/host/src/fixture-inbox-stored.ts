import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItem } from "@repo/features/inbox-wire";
import { type EntityPool, ephemeral, NOT_KEPT, ROWS_IN_COLLECTION } from "@repo/sync";
import { Effect, type Scope } from "effect";
import type { AppInboxItems } from "./app-state.js";
import { INBOX_THREAD, placedRow } from "./inbox-collections.js";
import { INBOX_MESSAGE, threadMessagesOf } from "./inbox-messages.js";
import { KEPT_LIST } from "./kept-lists.js";
import { type KeptWords, messageWordsOf } from "./kept-words.js";

export interface FixtureInboxStore {
  readonly lay: (items: AppInboxItems) => Effect.Effect<void>;
}

interface PlacedItem {
  readonly item: InboxItem;
  readonly taskId: string | null;
}

function placedOf(items: AppInboxItems): readonly PlacedItem[] {
  return [
    ...Object.entries(items[INBOX_SCOPE_KIND.TASK]).flatMap(([taskId, held]) =>
      held.map((item) => ({ item, taskId })),
    ),
    ...Object.values(items.agents ?? {}).flatMap((held) =>
      held.map((item) => ({ item, taskId: null })),
    ),
  ];
}

export function fixtureInboxStore(
  pool: EntityPool,
  words: KeptWords,
): Effect.Effect<FixtureInboxStore, never, Scope.Scope> {
  return Effect.gen(function* () {
    const threads = yield* pool.stand(INBOX_THREAD, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: { ...KEPT_LIST.INBOX, row: ROWS_IN_COLLECTION },
      owns: true,
    });

    const messages = yield* pool.stand(INBOX_MESSAGE, {
      kept: ephemeral(NOT_KEPT.KIND),
      owns: true,
      redraw: () => Effect.void,
      confirmation: () => undefined,
    });

    return {
      lay: (items) =>
        Effect.gen(function* () {
          const placed = placedOf(items);
          yield* messages.answer(placed.flatMap(({ item }) => threadMessagesOf(item)));
          const said = placed.flatMap(({ item }) => messageWordsOf(item));
          yield* Effect.ignore(Effect.tryPromise(() => words.replaced(said)));
          yield* threads.answer(placed.map(({ item, taskId }) => placedRow(item, taskId)));
        }),
    };
  });
}
