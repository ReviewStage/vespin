import type { DatabaseServices } from "@repo/database/core/query";
import {
  readSyncTail,
  type SyncLogRow,
  type SyncReachAsk,
  syncWindowOf,
} from "@repo/database/models/sync-log";
import type { SyncTopic } from "@repo/database/sync/notification";
import { LOG, type SyncTable } from "@repo/database/sync/sync-table";
import { Clock, Context, Duration, Effect, Layer, Metric, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { freshOnce } from "./fresh.js";

const TAIL = {
  MOST: 5_000,
  KEEP: Duration.minutes(2),
} as const;

export const LOOK_KIND = {
  OWN: "own",
  SHARED: "shared",
  SKIPPED: "skipped",
  TAILED: "tailed",
  FALLBACK: "fallback",
  TAIL: "tail",
} as const;

export type LookKind = (typeof LOOK_KIND)[keyof typeof LOOK_KIND];

export const TAIL_READ = "sync-tail";

const LOOKS = Metric.counter("app.live.looks", {
  description: "Looks a held live read took, by read and by how each was answered",
  incremental: true,
});

export function countLook(read: string, kind: LookKind): Effect.Effect<void> {
  return Metric.update(Metric.withAttributes(LOOKS, { read, kind }), 1);
}

interface Batch {
  readonly from: number;
  readonly settled: number;
  readonly at: number;
  readonly rows: readonly SyncLogRow[];
}

export interface TailView {
  readonly start: number;
  readonly settled: number;
  readonly behind: number;
  readonly floor: number | undefined;
  readonly rows: readonly SyncLogRow[];
}

export interface SyncTailService {
  readonly fresh: Effect.Effect<Option.Option<TailView>>;
  readonly latest: Effect.Effect<Option.Option<TailView>>;
}

const NO_TAIL: SyncTailService = {
  fresh: Effect.succeedNone,
  latest: Effect.succeedNone,
};

export const SyncTail = Context.Reference<SyncTailService>("@repo/service/SyncTail", {
  defaultValue: () => NO_TAIL,
});

function txidOf(txid: string): number {
  return Number(txid);
}

function viewOf(batches: readonly Batch[], behind: number, floor: number | undefined): TailView {
  const first = batches[0];
  const last = batches.at(-1);

  if (first === undefined || last === undefined) throw new Error("a tail view holds no batch");

  return {
    start: first.from,
    settled: last.settled,
    behind,
    floor,
    rows: batches.flatMap((batch) => batch.rows),
  };
}

export const syncTail = Layer.effect(
  SyncTail,
  Effect.gen(function* () {
    const services = yield* Effect.context<DatabaseServices>();
    let batches: readonly Batch[] = [];
    let latest = Option.none<TailView>();

    const read = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const kept = batches.filter((batch) => now - batch.at < Duration.toMillis(TAIL.KEEP));
      const past = kept.at(-1)?.settled;
      const tail = yield* readSyncTail({ past, most: TAIL.MOST });
      yield* countLook(TAIL_READ, LOOK_KIND.TAIL);

      const batch: Batch =
        past === undefined || tail.overflowed
          ? { from: tail.settled, settled: tail.settled, at: now, rows: [] }
          : { from: past, settled: tail.settled, at: now, rows: tail.rows };

      batches = past === undefined || tail.overflowed ? [batch] : [...kept, batch];
      latest = Option.some(viewOf(batches, tail.behind, tail.floor));

      return latest;
    }).pipe(
      Effect.provideContext(services),
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => Option.none<TailView>()),
    );

    const fresh = freshOnce(read);

    return {
      fresh: Effect.map(fresh, ({ value }) => value),
      latest: Effect.sync(() => latest),
    } satisfies SyncTailService;
  }),
);

export function tailCovers(view: TailView, from: number): boolean {
  return view.start <= from && from <= view.settled;
}

export function tailRowsFrom(view: TailView, from: number): readonly SyncLogRow[] {
  return view.rows.filter((row) => row.txids.some((txid) => txidOf(txid) >= from));
}

export interface LookGate {
  readonly unmoved: (txids: readonly string[]) => Effect.Effect<boolean>;
}

export interface GatedRead {
  readonly name: string;
  readonly tables: readonly SyncTable[];
  readonly topics: readonly SyncTopic[];
}

function gateable(tables: readonly SyncTable[]): boolean {
  return tables.every((table) => table.log?.writes === LOG.EVERY);
}

export function lookGate(read: GatedRead): Effect.Effect<Option.Option<LookGate>> {
  return Effect.gen(function* () {
    if (!gateable(read.tables) || read.topics.length === 0) return Option.none();
    const tail = yield* SyncTail;
    let seen = Option.map(yield* tail.latest, (view) => view.settled);

    const reach: SyncReachAsk = {
      tables: read.tables.map((table) => table.name),
      anyTopic: [],
      topics: read.topics,
    };

    const unmoved = (txids: readonly string[]) =>
      Effect.gen(function* () {
        const fresh = yield* tail.fresh;

        if (Option.isNone(fresh))
          return yield* Effect.as(countLook(read.name, LOOK_KIND.FALLBACK), false);
        const view = fresh.value;
        const from = seen;
        seen = Option.some(view.settled);

        if (Option.isNone(from) || !tailCovers(view, from.value)) {
          return yield* Effect.as(countLook(read.name, LOOK_KIND.FALLBACK), false);
        }

        const settledWake =
          txids.length > 0 ? txids.every((txid) => txidOf(txid) < view.settled) : view.behind === 0;

        if (!settledWake) return false;

        const moved = syncWindowOf(tailRowsFrom(view, from.value), reach).rows.length > 0;

        if (!moved) yield* countLook(read.name, LOOK_KIND.SKIPPED);

        return !moved;
      });

    return Option.some({ unmoved });
  });
}
