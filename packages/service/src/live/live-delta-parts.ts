import type { LiveStatement } from "@repo/database/core/live-statement";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  readSyncWindow,
  SYNC_LOG,
  syncStanding,
  syncWindowOf,
} from "@repo/database/models/sync-log";
import { TOPIC } from "@repo/database/sync/notification";
import { managerEveryoneSync } from "@repo/database/sync/tables";
import type { AnyLiveRead, LiveReadParams } from "@repo/features/live-read";
import {
  LIVE_FIRST_PAGE,
  LIVE_READ_HOLD,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { Effect, Record as EffectRecord, Option, Predicate } from "effect";
import { SqlClient } from "effect/sql";
import { heldOrStanding, inLookLane, unheldLook } from "../http/held-read.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { ownMovedKeys, syncMovedOf } from "../sync/live-query.js";
import {
  countLook,
  LOOK_KIND,
  SyncTail,
  type TailView,
  tailCovers,
  tailMayHold,
  tailRowsFrom,
} from "../sync/tail.js";
import { LIVE_ANSWER_ATTRIBUTE, WHOLE_REASON, type WholeReason } from "./answer-span.js";
import { pageParents, pageTokenOf } from "./live-pages.js";
import {
  emptyParts,
  LIVE_POLL_HOLD,
  PARTS_READ,
  type PartsRead,
  partsReadOf,
  type ReadParts,
  readParts,
  topicsNamed,
  topicsOf,
  wokenBy,
} from "./live-parts.js";
import { type BoundLiveRead, type PartOf, WithheldHealedAt } from "./live-read-binding.js";

const syncIdOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  sync: string,
): Effect.fn.Return<number | undefined, HostedRefusal> {
  if (sync === "") return undefined;
  const id = Number(sync);

  if (!/^\d{1,16}$/.test(sync) || !Number.isSafeInteger(id)) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return id;
});

interface DeltaStanding {
  readonly settled: number;
  readonly heldBack: boolean;
  readonly unsettled: boolean;
  readonly window: Effect.Success<ReturnType<typeof readSyncWindow>>;
  readonly whole: boolean;
  readonly because: WholeReason | undefined;
}

function wholeBecause(standing: {
  readonly from: number | undefined;
  readonly settled: number;
  readonly floor: number | undefined;
  readonly rows: number;
  readonly admissionMoved: boolean;
  readonly withheldHealedAt: number | undefined;
}): WholeReason | undefined {
  if (standing.from === undefined) return WHOLE_REASON.NO_SYNC;

  if (standing.from > standing.settled) return WHOLE_REASON.PAST_SETTLED;

  if (standing.floor !== undefined && standing.from < standing.floor) return WHOLE_REASON.BELOW_LOG;

  if (standing.rows > SYNC_LOG.MOST) return WHOLE_REASON.TOO_FAR_BEHIND;

  if (standing.admissionMoved) return WHOLE_REASON.ADMISSION_MOVED;

  const healedAt = standing.withheldHealedAt;

  return healedAt !== undefined && standing.from < healedAt && healedAt <= standing.settled
    ? WHOLE_REASON.WITHHELD_HELD
    : undefined;
}

function syncedParts<Part extends string>(
  queries: Record<Part, SealedLiveQueryWire>,
  sync: { readonly past?: string; readonly next: string; readonly heldBack?: true },
  gone: ReadonlyMap<Part, readonly string[]>,
): Record<Part, SealedLiveQueryWire> {
  return EffectRecord.map(queries, (sealed, part): SealedLiveQueryWire => {
    if (sync.past === undefined) return { ...sealed, sync };
    const { snapshot: _snapshot, ...delta } = sealed;
    const ofPart = gone.get(part) ?? [];

    return { ...delta, sync, ...(ofPart.length !== 0 && { gone: ofPart }) };
  });
}

function rowIds(sealed: SealedLiveQueryWire, key: string): ReadonlySet<string> {
  return new Set(
    (sealed.rows ?? []).flatMap((row) => {
      const id = Predicate.isObject(row) ? row[key] : undefined;

      return id === undefined ? [] : [String(id)];
    }),
  );
}

interface DeltaNarrowed<Part extends string> {
  readonly read: ReadParts<Part>;
  readonly gone: ReadonlyMap<Part, readonly string[]>;
}

interface DeltaLook<Part extends string> {
  readonly standing: DeltaStanding;
  readonly narrowed: Option.Option<DeltaNarrowed<Part>>;
}

function carriesAny<Part extends string>({ read, gone }: DeltaNarrowed<Part>): boolean {
  return (
    Object.values<SealedLiveQueryWire>(read.queries).some(({ rows }) => (rows ?? []).length > 0) ||
    [...gone.values()].some((ids) => ids.length > 0)
  );
}

const narrowedParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  delta: NonNullable<BoundLiveRead<Read>["delta"]>,
  params: LiveReadParams<Read>,
  rows: DeltaStanding["window"]["rows"],
): Effect.fn.Return<DeltaNarrowed<PartOf<Read>>, HostedRefusal, SqlClient.SqlClient> {
  const statements = delta.statements(params, syncMovedOf(rows));

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  const read = yield* readParts(
    statements.value,
    (sealer) => sealer.rows,
    PARTS_READ.ONE_CONNECTION,
  );

  const withheld = delta.withheld?.(params, syncMovedOf(rows));
  const gone = new Map<PartOf<Read>, readonly string[]>();

  for (const [part, keys] of ownMovedKeys(delta.own, rows)) {
    const found = rowIds(read.queries[part], delta.own.get(part)?.key ?? "");
    const missed = [...keys].filter((key) => !found.has(key));
    const kept = missed.length === 0 ? new Set() : yield* withheldKeys(withheld?.[part]);
    gone.set(part, missed.filter((key) => !kept.has(key)).toSorted());
  }

  return { read, gone };
});

const withheldKeys = /* @__PURE__ */ Effect.fnUntraced(function* (
  statement: Option.Option<LiveStatement> | undefined,
): Effect.fn.Return<ReadonlySet<string>, HostedRefusal, SqlClient.SqlClient> {
  if (statement === undefined) return new Set<string>();

  if (Option.isNone(statement)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* hostedStoreOrUnavailable(
    sql.unsafe<{ readonly id: string }>(statement.value.sql, [...statement.value.params]),
  );

  return new Set(rows.map((row) => String(row.id)));
});

const admissionLost = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  delta: NonNullable<BoundLiveRead<Read>["delta"]>,
  params: LiveReadParams<Read>,
  rows: DeltaStanding["window"]["rows"],
): Effect.fn.Return<boolean, HostedRefusal, SqlClient.SqlClient> {
  if (delta.lost === undefined || rows.length === 0) return false;

  return (yield* withheldKeys(delta.lost(params, syncMovedOf(rows)))).size > 0;
});

const deltaParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  sync: string,
  paged: boolean,
  unheld: boolean,
  client: string,
) {
  const delta = query.delta;

  if (delta === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const past = yield* syncIdOf(sync);
  const topics = yield* topicsOf(query, params, unheld);

  const reached =
    delta.reach === undefined ? topics : yield* topicsNamed(delta.reach(params), unheld);

  const accounts = new Set(reached.flatMap(([kind, id]) => (kind === TOPIC.ACCOUNT ? [id] : [])));
  const whole = new Set(delta.whole.map((table) => table.name));
  const withheldHealedAt = delta.withheld === undefined ? undefined : yield* WithheldHealedAt;
  let from = past;
  const passed = new Set<string>();
  const { fresh: freshTail } = yield* SyncTail;
  const waking = { tables: query.reads.map((table) => table.name), anyTopic: [], topics };

  const reach = {
    tables: waking.tables,
    anyTopic: delta.anyTopic.map((table) => table.name),
    topics: reached,
  };

  const tailMoves = (view: TailView, unsettled: boolean, ownWake: boolean) => {
    if (from === undefined || !tailCovers(view, from)) return true;

    if (!unsettled && tailMayHold(view, waking)) return true;
    const { rows } = syncWindowOf(tailRowsFrom(view, from), ownWake ? reach : waking);

    const because = wholeBecause({
      from,
      settled: view.settled,
      floor: view.floor,
      rows: rows.length,
      admissionMoved: false,
      withheldHealedAt,
    });

    return rows.length > 0 || because !== undefined;
  };

  const mayMove = Effect.fnUntraced(function* (
    { standing: { unsettled } }: DeltaLook<PartOf<Read>>,
    ownWake: boolean,
  ) {
    const view = yield* freshTail;

    if (Option.isNone(view)) return ownWake;

    if (unheld && view.value.behind === 0) return true;

    if (tailMoves(view.value, unsettled, ownWake)) return true;
    yield* countLook(query.name, LOOK_KIND.SKIPPED);

    return false;
  });

  const looked: Effect.Effect<DeltaStanding, HostedRefusal, DatabaseServices> = Effect.gen(
    function* () {
      const fresh = yield* freshTail;
      const tailed = Option.filter(fresh, (view) => from === undefined || tailCovers(view, from));

      const { settled, behind, window, unsettled } = Option.isSome(tailed)
        ? {
            settled: tailed.value.settled,
            behind: tailed.value.behind,
            window: {
              floor: tailed.value.floor,
              ...syncWindowOf(tailRowsFrom(tailed.value, from ?? tailed.value.settled), reach),
            },
            unsettled: tailMayHold(tailed.value, waking),
          }
        : yield* hostedStoreOrUnavailable(
            Effect.gen(function* () {
              const standing = Option.isSome(fresh) ? fresh.value : yield* syncStanding();

              const window = yield* readSyncWindow({
                past: from ?? standing.settled,
                settled: standing.settled,
                ...reach,
              });

              const unsettled = Option.isSome(fresh)
                ? tailMayHold(fresh.value, waking)
                : (yield* readSyncWindow({
                    past: standing.settled,
                    settled: Number.MAX_SAFE_INTEGER,
                    ...waking,
                  })).rows.length > 0;

              return { settled: standing.settled, behind: standing.behind, window, unsettled };
            }),
          );

      yield* countLook(query.name, Option.isSome(tailed) ? LOOK_KIND.TAILED : LOOK_KIND.FALLBACK);

      const admissionMoved =
        window.rows.some(
          (row) =>
            row.reached &&
            whole.has(row.table) &&
            (row.table === managerEveryoneSync.name ||
              row.topics.some(([kind, id]) => kind === TOPIC.ACCOUNT && accounts.has(id))),
        ) || (yield* admissionLost(delta, params, window.rows));

      const because = wholeBecause({
        from,
        settled,
        floor: window.floor,
        rows: window.rows.length,
        admissionMoved,
        withheldHealedAt,
      });

      return {
        settled,
        heldBack: behind > 0,
        unsettled,
        window,
        whole: because !== undefined,
        because,
      };
    },
  );

  const look: Effect.Effect<DeltaLook<PartOf<Read>>, HostedRefusal, DatabaseServices> = Effect.gen(
    function* () {
      const standing = yield* looked;

      if (standing.whole) return { standing, narrowed: Option.none() };

      const narrowed =
        standing.window.rows.length === 0
          ? Option.none()
          : Option.some(yield* narrowedParts<Read>(delta, params, standing.window.rows));

      if (!Option.exists(narrowed, carriesAny)) {
        from = standing.settled;

        for (const txid of standing.window.txids) passed.add(txid);
      }

      return { standing, narrowed };
    },
  );

  const moved = ({ standing, narrowed }: DeltaLook<PartOf<Read>>) =>
    standing.whole || Option.exists(narrowed, carriesAny);

  const poll = query.look ?? LIVE_POLL_HOLD.WATCHED_LOOK;

  const standingLook = unheld
    ? unheldLook(look, topics, poll, {
        holds: (at) => at.standing.heldBack && !moved(at),
        mayMove,
      })
    : look;

  const held =
    past === undefined || unheld
      ? { read: yield* standingLook, heardAt: Option.none<bigint>() }
      : yield* heldOrStanding(look, moved, topics, poll, LIVE_READ_HOLD, undefined, {
          holds: ({ standing: { unsettled } }) => unsettled,
          mayMove,
        });

  const { standing, narrowed } = held.read;

  if (standing.because !== undefined) {
    yield* Effect.annotateCurrentSpan({
      [LIVE_ANSWER_ATTRIBUTE.WHOLE_BECAUSE]: standing.because,
      [LIVE_ANSWER_ATTRIBUTE.CLIENT]: client,
      [LIVE_ANSWER_ATTRIBUTE.HELD]: past !== undefined && !unheld,
    });
  }

  const next = String(standing.settled);
  const heldBack = standing.heldBack ? ({ heldBack: true } as const) : undefined;

  const answering = Effect.gen(function* () {
    if (standing.whole && paged && delta.page !== undefined) {
      return yield* pagedParts(
        delta.page,
        params,
        standing.settled,
        undefined,
        partsReadOf(past === undefined),
      );
    }

    if (standing.whole) {
      const statements = query.statements(params);

      if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

      const read = yield* readParts(
        statements.value,
        (sealer) => sealer.rows,
        partsReadOf(past === undefined),
      );

      return { ...read, queries: syncedParts(read.queries, { next, ...heldBack }, new Map()) };
    }

    const { read, gone } = Option.isSome(narrowed)
      ? narrowed.value
      : {
          read: yield* emptyParts(query.declaration),
          gone: new Map<PartOf<Read>, readonly string[]>(),
        };

    const queries = syncedParts(read.queries, { past: String(past), next, ...heldBack }, gone);

    return {
      ...read,
      queries: wokenBy(queries, [...new Set([...passed, ...standing.window.txids])]),
    };
  });

  const answer = yield* unheld && standing.whole ? inLookLane(answering) : answering;

  if (query.woken !== undefined && Option.isSome(held.heardAt)) {
    yield* query.woken(held.heardAt.value);
  }

  return answer;
});

function atSnapshot(at: number): string {
  return `${at}:${at}:`;
}

const pagedParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  page: NonNullable<NonNullable<BoundLiveRead<Read>["delta"]>["page"]>,
  params: LiveReadParams<Read>,
  at: number,
  after: readonly string[] | undefined,
  reading: PartsRead,
) {
  const parents = yield* pageParents(page, params, at, after);
  const statements = page.statements(params, { keys: parents.keys, first: after === undefined });

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  const read = yield* readParts(statements.value, (sealer) => sealer.rows, reading);

  const sync = {
    next: String(at),
    ...Option.match(parents.next, { onNone: () => undefined, onSome: (word) => ({ page: word }) }),
  };

  const held = Option.isNone(parents.next) ? { snapshot: atSnapshot(at) } : undefined;

  const queries = EffectRecord.map(read.queries, (sealed): SealedLiveQueryWire => {
    const { snapshot: _snapshot, ...rows } = sealed;

    return { ...rows, sync, ...held };
  });

  return { ...read, queries };
});

export const liveDeltaParts = /* @__PURE__ */ Effect.fnUntraced(
  function* <Read extends AnyLiveRead>(
    query: BoundLiveRead<Read>,
    params: LiveReadParams<Read>,
    asked: {
      readonly sync: string | undefined;
      readonly page: string | undefined;
      readonly unheld: boolean;
    },
    client: string,
  ) {
    const page = query.delta?.page;

    if (asked.page === undefined || asked.page === LIVE_FIRST_PAGE) {
      const paged = asked.page === LIVE_FIRST_PAGE;

      return yield* deltaParts(query, params, asked.sync ?? "", paged, asked.unheld, client);
    }

    if (page === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    const token = yield* pageTokenOf(asked.page);

    const next = pagedParts(page, params, token.at, token.after, PARTS_READ.SIDE_BY_SIDE);

    return yield* asked.unheld ? inLookLane(next) : next;
  },
  (effect, query) => Effect.withSpan(effect, `web/live/${query.name}`),
);
