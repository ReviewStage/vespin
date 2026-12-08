import { MESSAGES_PINNED, type MessageRow } from "@repo/features/messages-live";
import { type HeldRows, type RowCollection, type RowKind, rowOf } from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Effect, type Semaphore } from "effect";
import { SWITCHED_STORED } from "./sync-switches.js";

export interface PinRow {
  readonly id: string;
  readonly agentId: string;
  readonly chatId: string;
  readonly seq: number;
  readonly pinnedAt: number;
  readonly pinnedByName: string | null;
  readonly pinnedById?: string | null | undefined;
}

export const PIN: RowKind<PinRow, never> = {
  key: (pin) => pin.id,
  stored: SWITCHED_STORED.PIN,
  keyed: (pin) => pin.id,
  indexed: [{ field: (pin) => pin.agentId }, { field: (pin) => pin.pinnedAt }],
  drawn: () => undefined,
};

export interface HeldPins {
  readonly collection: RowCollection<PinRow, string>;
  readonly rows: HeldRows<PinRow>;
  readonly turns: Semaphore.Semaphore;
}

export interface PinsLanding {
  readonly agentId: string | undefined;
  readonly rows: readonly MessageRow[];
  readonly gone: readonly string[];
  readonly whole: boolean;
}

function pinOf(message: MessageRow): PinRow | undefined {
  const { agentId, chatId, pinnedAt } = message;

  if (agentId === null || chatId === null || pinnedAt === null) return undefined;

  return {
    id: message.id,
    agentId,
    chatId,
    seq: message.seq,
    pinnedAt,
    pinnedByName: message.pinnedByName,
    pinnedById: message.pinnedById ?? null,
  };
}

function keptPins(
  collection: RowCollection<PinRow, string>,
  agentId: string,
): Effect.Effect<readonly PinRow[]> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createLiveQueryCollection({
            query: (q) => q.from({ pin: collection }).where(({ pin }) => eq(pin.agentId, agentId)),
            startSync: true,
            gcTime: 0,
          }),
        ),
        (made) => Effect.promise(() => made.cleanup()),
      );

      yield* Effect.promise(() => query.preload());

      return query.toArray.map((row) => rowOf<PinRow, object>(row));
    }),
  );
}

function overCap(pins: readonly PinRow[]): readonly string[] {
  return pins
    .toSorted((one, other) => other.seq - one.seq)
    .slice(MESSAGES_PINNED)
    .map((pin) => pin.id);
}

export function pinsLanded(held: HeldPins, landing: PinsLanding): Effect.Effect<void> {
  return held.turns.withPermits(1)(
    Effect.gen(function* () {
      const { agentId } = landing;

      const pinned = landing.rows.flatMap((message) => {
        const pin = pinOf(message);

        return pin !== undefined && pin.agentId === agentId ? [pin] : [];
      });

      const unpinned = landing.rows.flatMap((message) =>
        message.pinnedAt === null ? [message.id] : [],
      );

      const reread = agentId !== undefined && (landing.whole || pinned.length > 0);
      const kept = reread ? yield* keptPins(held.collection, agentId) : [];
      const answered = new Set(pinned.map((pin) => pin.id));

      const dropped = landing.whole
        ? kept.flatMap((pin) => (answered.has(pin.id) ? [] : [pin.id]))
        : [];

      const gone = new Set([...landing.gone, ...unpinned, ...dropped]);
      const standing = new Map(kept.filter((pin) => !gone.has(pin.id)).map((pin) => [pin.id, pin]));

      for (const pin of pinned) standing.set(pin.id, pin);
      const evicted = overCap([...standing.values()]);

      yield* held.rows.answer(
        pinned.filter((pin) => !evicted.includes(pin.id)),
        { gone: [...gone, ...evicted] },
      );
    }),
  );
}
