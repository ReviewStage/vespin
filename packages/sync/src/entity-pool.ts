import {
  BasicIndex,
  createLiveQueryCollection,
  IR,
  type LoadSubsetOptions,
  type VirtualRowProps,
} from "@tanstack/db";
import {
  Clock,
  Data,
  Deferred,
  Duration,
  Effect,
  Equal,
  Exit,
  FiberSet,
  Option,
  Predicate,
  PubSub,
  Result,
  Schema,
  Scope,
  Semaphore,
  Stream,
  Struct,
} from "effect";
import { v7 as uuidv7 } from "uuid";
import { type Ephemeral, ephemeral, keptOf, NOT_KEPT } from "./read-keeping.js";
import { QUEUED_WRITE_REPLAYED_FOR_MS } from "./replay-age.js";
import {
  type CollectionMark,
  type KeepCollection,
  placedRow,
  type RowCollection,
  rowChanges,
  type SyncedCollection,
  syncedCollection,
} from "./synced-collection.js";

export const ROW_GONE: unique symbol = Symbol("the row is gone");

export const QUEUE_BOUND = 200;

const INDEXED_LATER = Duration.seconds(5);

const INDEXED_UNDRAWN = Duration.minutes(1);

export interface StoredKind {
  readonly name: string;
  readonly version: number;
}

type IndexedField<Row extends object> = Parameters<RowCollection<Row, string>["createIndex"]>[0];

interface Indexed<Row extends object> {
  readonly field: IndexedField<Row>;
  readonly after?: readonly (keyof Row & string)[];
  readonly later?: true;
}

export interface HeldWindow {
  readonly preload: () => Promise<void>;
  readonly cleanup: () => Promise<void>;
}

export interface FirstWindow extends HeldWindow {
  readonly toArray: readonly VirtualRowProps[];
}

export interface RestoredBehind<Row> {
  readonly leads?: (row: Row) => boolean;
  readonly newest?: NewestRows<keyof Row & string>;
  readonly with?: (held: readonly string[]) => readonly string[];
}

export interface RowKind<Row extends object, Change, Window extends HeldWindow = HeldWindow> {
  readonly key: (row: Row) => string;
  readonly stored?: StoredKind;
  readonly keptOffDisk?: true;
  readonly indexed?: readonly Indexed<Row>[];
  readonly first?: (rows: RowCollection<Row, string>) => Window;
  readonly byKeys?: (keys: readonly string[]) => LoadSubsetOptions;
  readonly drawn: (change: Change, row: Row | undefined) => Row | typeof ROW_GONE | undefined;
}

export interface MadeRow<Row> {
  readonly made: Row;
}

export interface WholeChange<Row> extends MadeRow<Row> {
  (row: Row): Partial<Row>;
}

export type FieldChange<Row> =
  | ((row: Row) => Partial<Row> | typeof ROW_GONE)
  | MadeRow<Row>
  | WholeChange<Row>;

export function wholeChange<Row extends object>(whole: Row): WholeChange<Row> {
  return Object.assign((_row: Row) => whole, { made: whole });
}

function movesRow<Row extends object>(row: Row, fields: Partial<Row>): boolean {
  for (const name in fields) {
    if (Object.hasOwn(fields, name) && !Equal.equals(row[name], fields[name])) return true;
  }

  return false;
}

export function readByField<Row extends object>(
  field: keyof Row & string,
): (keys: readonly string[]) => LoadSubsetOptions {
  return (keys) => ({ where: new IR.Func("in", [new IR.PropRef([field]), new IR.Value(keys)]) });
}

export function fieldKind<Row extends object>(
  key: (row: Row) => string,
): RowKind<Row, FieldChange<Row>> {
  return {
    key,
    drawn: (change, row) => {
      if (!Predicate.isFunction(change)) return row === undefined ? change.made : undefined;

      if (row === undefined) return "made" in change ? change.made : undefined;
      const fields = change(row);

      if (fields === ROW_GONE) return ROW_GONE;

      return movesRow(row, fields) ? { ...row, ...fields } : undefined;
    },
  };
}

export type Confirmation = (txid: string) => Effect.Effect<void>;

export const ROWS_IN_COLLECTION = "collection";

export interface KeptRead<Row> {
  readonly name: string;
  readonly kind: string;
  readonly workspace?: string | undefined;
  readonly keeps?: (row: Row) => boolean;
  readonly bound?: {
    readonly size: (row: Row) => number;
    readonly within: number;
  };
  readonly row: Schema.Schema<Row> | typeof ROWS_IN_COLLECTION;
}

export interface KeptRow {
  readonly key: string;
  readonly row: unknown;
}

export type KeptHeld =
  | { readonly every: readonly string[] }
  | { readonly appended: readonly string[]; readonly ahead?: readonly string[] };

export interface KeptAnswer {
  readonly read: string;
  readonly kind: string;
  readonly workspace: string | undefined;
  readonly upserted: readonly KeptRow[];
  readonly deleted: readonly string[];
  readonly held: KeptHeld;
  readonly cursor: unknown;
}

export interface KeptName {
  readonly read: string;
  readonly kind: string;
  readonly workspace: string | undefined;
}

export interface KeptLoad {
  readonly rows: readonly unknown[];
  readonly cursor: unknown;
}

export interface KeptHeldKeys {
  readonly keys: readonly string[];
  readonly cursor: unknown;
}

export interface RowsStore {
  readonly answered: (answer: KeptAnswer) => Effect.Effect<void>;
  readonly loaded: (read: KeptName) => Effect.Effect<KeptLoad | undefined>;
  readonly held?: (read: KeptName) => Effect.Effect<KeptHeldKeys | undefined>;
  readonly keyed?: (
    read: KeptName,
    keys: readonly string[],
  ) => Effect.Effect<readonly unknown[] | undefined>;
}

export interface PoolRead<Row, Change = unknown> {
  readonly redraw: (keys: readonly string[]) => Effect.Effect<void>;
  readonly confirmation: () => Confirmation | undefined;
  readonly adopts?: (row: Row) => boolean;
  readonly ranks?: (row: Row) => number;
  readonly beside?: {
    readonly shows: (key: string) => boolean;
    readonly take: (change: Change) => void;
  };
  readonly kept: KeptRead<Row> | Ephemeral;
  readonly owns?: true;
  readonly restores?: true | RestoredBehind<Row>;
}

export interface HeldRows<Row extends object, Change = unknown> {
  readonly answer: (rows: readonly Row[], answered?: Answered) => Effect.Effect<readonly string[]>;
  readonly holds: (key: string) => boolean;
  readonly rows: () => readonly Row[];
  readonly row: (key: string) => Row | undefined;
  readonly pending: () => readonly string[];
  readonly synced: () => readonly Row[];
  readonly standing: () => readonly Change[];
  readonly stored: unknown;
  readonly loaded: boolean;
  readonly onDisk: boolean;
  readonly restored: Effect.Effect<void>;
  readonly accepted: Effect.Effect<void>;
  readonly unrestored: () => boolean;
}

export type Answered = {
  readonly at?: bigint;
  readonly cursor?: unknown;
} & (
  | { readonly held?: readonly string[]; readonly gone?: undefined }
  | { readonly gone: readonly string[]; readonly held?: undefined }
);

export interface Written<Change, Answer> {
  readonly answer: Answer;
  readonly txid: string | undefined;
  readonly settled?: true;
  readonly taken?: Change;
  readonly standsAs?: Change;
  readonly carried?: Effect.Effect<void>;
}

export interface Refused<Answer, Change = never> {
  readonly refused: Answer;
  readonly unanswered?: true;
  readonly taken?: Change;
}

export interface QueuedWrite<Input, Answer> {
  readonly name: string;
  readonly input: Schema.Codec<Input, unknown>;
  readonly queued: (input: Input) => Answer;
  readonly holds?: (input: Input) => boolean;
  readonly coalesced?: (
    queued: Input,
    next: Input,
    joining: { readonly sent: boolean },
  ) => Input | undefined;
}

export interface Sent {
  readonly key: string;
  readonly waited: boolean;
}

export interface QueuedEntry {
  readonly name: string;
  readonly key: string;
  readonly input: unknown;
  readonly laidAt: number;
}

export interface BesideChange<Row extends object, Change, Input, Answer> {
  readonly kind: RowKind<Row, Change>;
  readonly keys: (input: Input) => readonly string[];
  readonly change: (input: Input) => Change;
  readonly confirmedBy: (answer: Answer) => string | undefined;
  readonly settled?: true;
}

export type AnyBeside<Input, Answer> = <Result>(
  use: <Row extends object, Change>(beside: BesideChange<Row, Change, Input, Answer>) => Result,
) => Result;

export function anyBeside<Row extends object, Change, Input, Answer>(
  beside: BesideChange<Row, Change, Input, Answer>,
): AnyBeside<Input, Answer> {
  return (use) => use(beside);
}

export interface WriteDeclaration<Row extends object, Change, Input, Answer> {
  readonly kind: RowKind<Row, Change>;
  readonly keys: (input: Input) => readonly string[];
  readonly change: (input: Input) => Change;
  readonly send: (
    input: Input,
    sent: Sent,
  ) => Effect.Effect<Written<Change, Answer> | Refused<Answer, Change>>;
  readonly queue?: QueuedWrite<Input, Answer>;
  readonly beside?: (input: Input) => readonly AnyBeside<Input, Answer>[];
}

export type AnyWrite = <Result>(
  use: <Row extends object, Change, Input, Answer>(
    declaration: WriteDeclaration<Row, Change, Input, Answer>,
  ) => Result,
) => Result;

export function anyWrite<Row extends object, Change, Input, Answer>(
  declaration: WriteDeclaration<Row, Change, Input, Answer>,
): AnyWrite {
  return (use) => use(declaration);
}

export interface OutboxStore {
  readonly added: (entry: QueuedEntry) => Effect.Effect<void>;
  readonly removed: (entry: QueuedEntry) => Effect.Effect<void>;
  readonly replaced: (entry: QueuedEntry) => Effect.Effect<void>;
}

export interface NewestRows<Field extends string = string> {
  readonly by: Field;
  readonly limit: number;
}

export interface RowWindow<Field extends string = string> {
  readonly where: Readonly<Partial<Record<Field, string | boolean>>>;
  readonly newest?: NewestRows<Field> | undefined;
}

export type RowsNow = (stored: StoredKind, window: RowWindow) => readonly object[] | undefined;

export interface CollectionsStore {
  readonly keep: (stored: StoredKind) => KeepCollection | undefined;
  readonly rowsNow?: RowsNow | undefined;
  readonly scope: Scope.Scope;
  readonly heldRows: number | undefined;
}

export const QUEUED_ON_RESET = {
  SENT_FIRST: "sent-first",
  DISCARDED: "discarded",
} as const;

export type QueuedOnReset = (typeof QUEUED_ON_RESET)[keyof typeof QUEUED_ON_RESET];

export class ReplicaWritesWaiting extends Data.TaggedError("ReplicaWritesWaiting") {}

export interface PoolStore {
  readonly outbox?: OutboxStore | undefined;
  readonly rows?: RowsStore | undefined;
  readonly collections?: (() => CollectionsStore | undefined) | undefined;
  readonly settled?: Effect.Effect<void> | undefined;
  readonly stood?: Effect.Effect<void> | undefined;
  readonly forget?: Effect.Effect<void> | undefined;
}

export interface PoolOptions {
  readonly mintKey?: () => string;
  readonly replayedForMs?: number;
  readonly replayRefused: Effect.Effect<void>;
  readonly holder?: (() => string | undefined) | undefined;
  readonly store?: PoolStore | undefined;
  readonly drawn?: Effect.Effect<void> | undefined;
}

export interface StandingRows<Row extends object> {
  readonly collection: RowCollection<Row, string>;
  readonly pending: ReadonlyMap<string, Row | typeof ROW_GONE>;
  readonly drawn: RowCollection<Row, string>;
  readonly onDisk: boolean;
}

export interface EntityPool {
  readonly stand: <Row extends object, Change>(
    kind: RowKind<Row, Change>,
    read: PoolRead<Row, Change>,
  ) => Effect.Effect<HeldRows<Row, Change>, never, Scope.Scope>;
  readonly write: <Row extends object, Change, Input, Answer>(
    declaration: WriteDeclaration<Row, Change, Input, Answer>,
    input: Input,
  ) => Effect.Effect<Answer>;
  readonly collection: <Row extends object, Change>(
    kind: RowKind<Row, Change>,
  ) => Effect.Effect<RowCollection<Row, string>>;
  readonly warm: <Row extends object, Change>(kind: RowKind<Row, Change>) => Effect.Effect<void>;
  readonly first: <Row extends object, Change, Window extends HeldWindow>(
    kind: RowKind<Row, Change, Window>,
  ) => Effect.Effect<Window | undefined>;
  readonly relieve: Effect.Effect<void>;
  readonly standing: <Row extends object, Change>(
    kind: RowKind<Row, Change>,
  ) => StandingRows<Row> | undefined;
  readonly watch: (heard: () => void) => () => void;
  readonly moves: () => number;
  readonly row: <Row extends object, Change>(
    kind: RowKind<Row, Change>,
    key: string,
  ) => Row | undefined;
  readonly rowsNow: <Row extends object, Change>(
    kind: RowKind<Row, Change>,
    window: RowWindow<keyof Row & string>,
  ) => readonly Row[] | undefined;
  readonly queued: () => readonly QueuedEntry[];
  readonly queueMoves: Stream.Stream<void>;
  readonly requeue: (
    entries: readonly QueuedEntry[],
    writes: readonly AnyWrite[],
  ) => Effect.Effect<void>;
  readonly resend: Effect.Effect<void>;
  readonly resetReplica: (queued: QueuedOnReset) => Effect.Effect<void, ReplicaWritesWaiting>;
}

interface Holding<Row, Change = unknown> {
  readonly read: PoolRead<Row, Change>;
  held: Set<string>;
  adopted: ReadonlySet<string>;
  reported: Map<string, Row>;
  reportsWhole: boolean;
  unrestored: boolean;
  readonly unreported: Set<string>;
  readonly showsAll: boolean;
}

interface Standing<Change> {
  readonly keys: readonly string[];
  change: Change;
  readonly laidBack: boolean;
  readonly early?: { now: boolean };
}

interface Turn {
  readonly answered: Deferred.Deferred<void>;
  readonly reached: Deferred.Deferred<void>;
  readonly dropped: Deferred.Deferred<void>;
  before: readonly Turn[];
}

const RETRIED = {
  KEPT: "kept",
  REFUSED: "refused",
  TOLD: "told",
  UNANSWERED: "unanswered",
  LET_GO: "let-go",
  LAPSED: "lapsed",
  BEHIND: "behind",
} as const;

type Retried = (typeof RETRIED)[keyof typeof RETRIED];

interface Waiting {
  entry: QueuedEntry;
  readonly keys: readonly string[];
  readonly turn: Turn;
  readonly retried: Effect.Effect<Retried>;
  readonly letGo: Effect.Effect<void>;
  readonly joined: (next: Pick<QueuedEntry, "input">) => Joined | undefined;
}

interface Joined {
  readonly redrawn: Effect.Effect<void>;
  readonly answered: Effect.Effect<unknown>;
}

function joinedBy<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  queue: Queue,
  name: string,
  keys: readonly string[],
): Waiting | undefined {
  return queue.waiting.findLast(
    (each) =>
      each.entry.name === name &&
      each.keys.length === keys.length &&
      keys.every((key) => each.keys.includes(key) && rows.lastWrites.get(key) === each.turn),
  );
}

interface Queue {
  readonly options: PoolOptions | undefined;
  readonly confirming: FiberSet.FiberSet<void>;
  readonly lock: Semaphore.Semaphore;
  readonly moves: PubSub.PubSub<void>;
  waiting: readonly Waiting[];
  reset: Deferred.Deferred<void>;
}

function movedTo(queue: Queue, waiting: readonly Waiting[]): Effect.Effect<void> {
  return Effect.suspend(() => {
    queue.waiting = waiting;

    return Effect.asVoid(PubSub.publish(queue.moves, undefined));
  });
}

interface KindPlace {
  readonly kinds: Map<object, unknown>;
  readonly scope: Scope.Scope;
  readonly keep?: KeepCollection;
  readonly rowsNow?: RowsNow | undefined;
  readonly heldRows?: number | undefined;
}

interface KindRows<Row extends object, Change> {
  readonly kind: RowKind<Row, Change>;
  synced: SyncedCollection<Row, string>;
  readonly reads: Set<Holding<Row, Change>>;
  standing: readonly Standing<Change>[];
  readonly lastWrites: Map<string, Turn>;
  readonly takenAt: Map<string, bigint>;
  drawn: SyncedCollection<Row, string>;
  readonly heard: () => void;
  readonly eased: () => void;
  scope: Scope.Closeable;
  used: number;
  own: number;
  busy: number;
  whole: Deferred.Deferred<boolean> | undefined;
}

function drawnRow<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  key: string,
  before?: Standing<Change>,
): Row | undefined {
  let row = rows.synced.row(key);

  for (const write of rows.standing) {
    if (write === before) break;

    if (!write.keys.includes(key)) continue;
    const drawn = rows.kind.drawn(write.change, row);

    if (drawn === ROW_GONE) row = undefined;
    else if (drawn !== undefined) row = drawn;
  }

  return row;
}

function pendingOf<Row extends object, Change>(
  rows: KindRows<Row, Change>,
): ReadonlyMap<string, Row | typeof ROW_GONE> {
  const pending = new Map<string, Row | typeof ROW_GONE>();

  for (const key of new Set(rows.standing.flatMap((write) => write.keys))) {
    const drawn = drawnRow(rows, key);

    if (drawn !== undefined) pending.set(key, drawn);
    else if (rows.synced.row(key) !== undefined) pending.set(key, ROW_GONE);
  }

  return pending;
}

function drawnTaken<Row extends object, Change>(rows: KindRows<Row, Change>): void {
  const drawn = new Map<string, Row>();

  for (const [key, row] of pendingOf(rows)) if (row !== ROW_GONE) drawn.set(key, row);

  rows.drawn.take(drawn);
}

function windowOver<Row extends object>(
  synced: SyncedCollection<Row, string>,
  found: readonly Row[],
  { where, newest }: RowWindow<keyof Row & string>,
): readonly Row[] {
  const fields = Struct.keys(where);

  const laid = [
    ...synced.over(found, (row) => fields.every((field) => row[field] === where[field])).values(),
  ];

  if (newest === undefined) return laid;
  const { by, limit } = newest;
  const placeOf = (row: Row) => Number(row[by]);

  const floor = found.length < limit ? Number.NEGATIVE_INFINITY : Math.min(...found.map(placeOf));

  return laid
    .filter((row) => placeOf(row) >= floor)
    .toSorted((one, other) => placeOf(other) - placeOf(one))
    .slice(0, limit);
}

function shows<Row, Change>(holding: Holding<Row, Change>, key: string): boolean {
  return (
    holding.showsAll ||
    holding.held.has(key) ||
    holding.adopted.has(key) ||
    holding.read.beside?.shows(key) === true
  );
}

function shown<Row, Change>(holding: Holding<Row, Change>): readonly string[] {
  return [...holding.held, ...[...holding.adopted].filter((key) => !holding.held.has(key))];
}

interface Held {
  readonly window: HeldWindow;
  readonly ready: Promise<boolean>;
  readonly scope: Scope.Closeable;
}

function heldOf(window: HeldWindow, scope: Scope.Scope): Held {
  return {
    window,
    ready: window.preload().then(
      () => true,
      () => false,
    ),
    scope: Scope.forkUnsafe(scope),
  };
}

function idle<Row extends object, Change>(rows: KindRows<Row, Change>): boolean {
  return (
    rows.reads.size === 0 &&
    rows.standing.length === 0 &&
    rows.lastWrites.size === 0 &&
    rows.busy === 0 &&
    rows.synced.collection.subscriberCount <= rows.own &&
    rows.drawn.collection.subscriberCount === 0
  );
}

function kindsIn(kinds: Map<object, unknown>): readonly KindRows<object, unknown>[] {
  // SAFETY: every value a place's map holds is the rows the pool made for the kind it is keyed by.
  return [...kinds.values()] as readonly KindRows<object, unknown>[];
}

function heldIn(kinds: Map<object, unknown>): number {
  return kindsIn(kinds).reduce((held, rows) => held + rows.synced.collection.size, 0);
}

function heldByAny<Row, Change>(reads: ReadonlySet<Holding<Row, Change>>, key: string): boolean {
  return [...reads].some((holding) => holding.held.has(key));
}

function holdersOf<Row, Change>(
  reads: ReadonlySet<Holding<Row, Change>>,
  keys: readonly string[],
  except?: Holding<Row, Change>,
): readonly Holding<Row, Change>[] {
  return [...reads].filter(
    (holding) => holding !== except && keys.some((key) => shows(holding, key)),
  );
}

function unreadFromDisk<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  keys: readonly string[],
): Effect.Effect<ReadonlySet<string>> {
  return Effect.suspend(() => {
    const unloaded = keys.filter((key) => rows.synced.row(key) === undefined);
    const { byKeys } = rows.kind;

    if (unloaded.length === 0) return Effect.succeed(new Set<string>());

    if (byKeys === undefined) return Effect.succeed(new Set(unloaded));

    return Effect.map(rows.synced.read(byKeys(unloaded)), (loaded) => {
      if (loaded === undefined) {
        return new Set(unloaded.filter((key) => rows.synced.row(key) === undefined));
      }

      rows.synced.adopt(unloaded.flatMap((key) => loaded.get(key) ?? []));

      return new Set<string>();
    });
  });
}

function takes<Row, Change>(holding: Holding<Row, Change>, key: string): boolean {
  return holding.showsAll || holding.held.has(key) || holding.adopted.has(key);
}

function untakenBy<Row, Change>(
  holders: readonly Holding<Row, Change>[],
  keys: readonly string[],
): readonly string[] {
  return keys.filter((key) => !holders.some((holding) => takes(holding, key)));
}

function standInFor<Row extends object, Change>(keys: readonly string[]): Holding<Row, Change> {
  return {
    held: new Set(),
    adopted: new Set(keys),
    reported: new Map(),
    reportsWhole: true,
    unrestored: false,
    unreported: new Set(),
    showsAll: false,
    read: {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: ephemeral(NOT_KEPT.POOL),
      owns: true,
    },
  };
}

function confirmersOf<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  keys: readonly string[],
  earlier: Effect.Effect<void>,
): Effect.Effect<readonly Holding<Row, Change>[]> {
  return Effect.andThen(
    earlier,
    Effect.suspend(() => {
      const holders = holdersOf(rows.reads, keys);
      const untaken = untakenBy(holders, keys);

      if (!rows.synced.kept || (untaken.length === 0 && holders.length > 0)) {
        return Effect.succeed(holders);
      }

      return Effect.map(unreadFromDisk(rows, untaken), (unread) => {
        const since = holdersOf(rows.reads, keys);
        const left = untakenBy(since, keys).filter((key) => !unread.has(key));

        return left.length === 0 && (since.length > 0 || unread.size > 0)
          ? since
          : [...since, standInFor<Row, Change>(left)];
      });
    }),
  );
}

function redrawn<Row, Change>(
  holdings: readonly Holding<Row, Change>[],
  keys: readonly string[],
): Effect.Effect<void> {
  if (keys.length === 0) return Effect.void;

  return Effect.forEach(holdings, (holding) => holding.read.redraw(keys), { discard: true });
}

function standingOver<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  key: string,
): boolean {
  return rows.standing.some((write) => write.keys.includes(key));
}

function movedBy<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  keys: readonly string[],
  step: () => void,
): Effect.Effect<void> {
  const before = keys.map((key) => [drawnRow(rows, key), standingOver(rows, key)] as const);
  const showing = holdersOf(rows.reads, keys);
  step();

  const moved = keys.filter(
    (key, at) => !Equal.equals(before[at], [drawnRow(rows, key), standingOver(rows, key)] as const),
  );

  if (moved.length === 0) return Effect.void;
  rows.heard();

  return redrawn([...new Set([...showing, ...holdersOf(rows.reads, moved)])], moved);
}

function loadsHeard<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  scope: Scope.Scope,
): Effect.Effect<void> {
  return Effect.suspend(() => {
    const subscription = rows.synced.collection.subscribeChanges(
      (changes) => {
        if (changes.some((change) => standingOver(rows, String(change.key)))) rows.heard();
        rows.eased();
      },
      { includeInitialState: false },
    );

    return Scope.addFinalizer(
      scope,
      Effect.sync(() => subscription.unsubscribe()),
    );
  });
}

function unreported<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  keys: readonly string[],
): void {
  if (keys.some((key) => standingOver(rows, key))) rows.heard();

  for (const holding of rows.reads) {
    if (keptOf(holding.read.kept) === undefined) continue;

    if (holding.reportsWhole && !holding.unrestored) continue;

    for (const key of keys) holding.unreported.add(key);
  }
}

function adopted<Row extends object, Change>(rows: KindRows<Row, Change>, keys: readonly string[]) {
  for (const key of keys) {
    const row = drawnRow(rows, key);

    if (row === undefined || answeredAnywhere(rows, key)) continue;

    for (const holding of rows.reads) {
      if (shows(holding, key) || holding.read.adopts?.(row) !== true) continue;
      holding.adopted = new Set([...holding.adopted, key]);
    }
  }
}

function unadopted<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  keys: readonly string[],
) {
  const loose = keys.filter((key) => !standingOver(rows, key));

  for (const holding of rows.reads) {
    if (!loose.some((key) => holding.adopted.has(key))) continue;
    holding.adopted = new Set([...holding.adopted].filter((key) => !loose.includes(key)));
  }
}

function patchedAndDrawn<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  upserted: ReadonlyMap<string, Row>,
  deleted: readonly string[],
): Effect.Effect<readonly string[]> {
  return Effect.suspend(() => {
    const written = rows.synced.patch(upserted, deleted, relistedMark(rows, upserted));
    unreported(rows, written);

    return Effect.as(redrawn(holdersOf(rows.reads, written), written), written);
  });
}

function dependsOn(turn: Turn, on: Turn): boolean {
  const seen = new Set<Turn>();
  const left = [...turn.before];

  for (let each = left.pop(); each !== undefined; each = left.pop()) {
    if (each === on) return true;

    if (seen.has(each)) continue;
    seen.add(each);
    left.push(...each.before);
  }

  return false;
}

function awaitEach(
  turns: readonly Turn[],
  of: (turn: Turn) => Deferred.Deferred<void>,
): Effect.Effect<void> {
  return Effect.forEach(turns, (turn) => Deferred.await(of(turn)), { discard: true });
}

function newer<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  keyed: ReadonlyMap<string, Row>,
  at: bigint | undefined,
): ReadonlyMap<string, Row> {
  if (at === undefined) return keyed;
  const taken = new Map<string, Row>();

  for (const [key, row] of keyed) {
    const takenAt = rows.takenAt.get(key);

    if (takenAt !== undefined && takenAt > at) continue;
    taken.set(key, row);
    rows.takenAt.set(key, at);
  }

  return taken;
}

function movedOnly<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  keyed: ReadonlyMap<string, Row>,
  gone: readonly string[],
  at: bigint | undefined,
  marks: readonly CollectionMark[],
): Effect.Effect<readonly string[]> {
  const placed: string[] = [];
  const deleted: string[] = [];
  const goneKeys = new Set(gone);
  const upserted = new Map([...newer(rows, keyed, at)].filter(([key]) => !goneKeys.has(key)));

  for (const key of keyed.keys()) {
    if (holding.held.has(key) || goneKeys.has(key)) continue;
    holding.held.add(key);
    placed.push(key);
  }

  for (const key of goneKeys) {
    const held = holding.held.delete(key);

    if (held) placed.push(key);

    if (rows.synced.kept ? holding.read.owns !== true : !held || heldByAny(rows.reads, key)) {
      continue;
    }

    deleted.push(key);
    rows.takenAt.delete(key);
  }

  const written = rows.synced.patch(upserted, deleted, marks);
  unreported(rows, [...written, ...placed]);

  return Effect.as(redrawn(holdersOf(rows.reads, written, holding), written), [
    ...new Set([...written, ...placed]),
  ]);
}

const LAID_A_SLICE = 500;

const RESTORED_PART = 100;

function stillTaken<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  taken: Iterable<readonly [string, Row]>,
  at: bigint | undefined,
): Map<string, Row> {
  const still = new Map<string, Row>();

  for (const [key, row] of taken) {
    if (at === undefined || rows.takenAt.get(key) === at) still.set(key, row);
  }

  return still;
}

function laidAhead<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  taken: ReadonlyMap<string, Row>,
  at: bigint | undefined,
): Effect.Effect<readonly string[]> {
  if (rows.synced.kept || rows.synced.held().size > 0 || taken.size <= LAID_A_SLICE)
    return Effect.succeed([]);

  return Effect.gen(function* () {
    const entries = [...taken];
    const laid: string[] = [];

    for (let from = 0; from < entries.length; from += LAID_A_SLICE) {
      if (from > 0) yield* Effect.yieldNow;
      const slice = stillTaken(rows, entries.slice(from, from + LAID_A_SLICE), at);
      laid.push(...rows.synced.patch(slice, []));
    }

    return laid;
  });
}

function answeredWhole<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  taken: ReadonlyMap<string, Row>,
  keys: Set<string>,
  marks: readonly CollectionMark[] = [],
  laid: readonly string[] = [],
): Effect.Effect<readonly string[]> {
  const was = holding.held;
  holding.held = keys;
  holding.reportsWhole = true;

  const placed = [
    ...[...keys].filter((key) => !was.has(key)),
    ...[...was].filter((key) => !keys.has(key)),
  ];

  if (rows.synced.kept) return keptWhole(rows, holding, taken, placed, marks);
  const next = new Map(rows.synced.held());

  for (const [key, row] of taken) next.set(key, row);

  for (const key of was) {
    if (heldByAny(rows.reads, key)) continue;
    next.delete(key);
    rows.takenAt.delete(key);
  }

  const written = [...new Set([...laid, ...rows.synced.take(next)])];
  unreported(rows, written);

  return Effect.as(redrawn(holdersOf(rows.reads, written, holding), written), [
    ...new Set([...written, ...placed]),
  ]);
}

function keptWhole<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  taken: ReadonlyMap<string, Row>,
  placed: readonly string[],
  marks: readonly CollectionMark[],
): Effect.Effect<readonly string[]> {
  const keys = holding.held;

  const written = Effect.suspend(() => {
    if (holding.read.owns !== true) return Effect.succeed(rows.synced.patch(taken, [], marks));
    const synced = rows.synced.held();
    const others = new Set([...rows.reads].filter((each) => each !== holding));
    const next = new Map<string, Row>();

    for (const key of keys) {
      const row = taken.get(key) ?? rows.synced.row(key);

      if (row !== undefined) next.set(key, row);
    }

    if ([...keys].some((key) => !next.has(key))) {
      const known = new Set<string>([...synced.keys(), ...rows.synced.collection.keys()]);

      const deleted = [...known].filter((key) => !keys.has(key) && !heldByAny(others, key));

      for (const key of deleted) rows.takenAt.delete(key);

      return Effect.succeed(rows.synced.patch(next, deleted, marks));
    }

    for (const [key, row] of synced) {
      if (!next.has(key) && heldByAny(others, key)) next.set(key, row);
    }

    for (const key of synced.keys()) if (!next.has(key)) rows.takenAt.delete(key);

    return Effect.succeed(rows.synced.replace(next, marks));
  });

  return Effect.flatMap(written, (moved) => {
    unreported(rows, moved);

    return Effect.as(redrawn(holdersOf(rows.reads, moved, holding), moved), [
      ...new Set([...moved, ...placed]),
    ]);
  });
}

const NO_WORKSPACE = "";

const keptCursorsSchema = Schema.Record(Schema.String, Schema.Unknown);

type KeptCursors = typeof keptCursorsSchema.Type;

const decodeKeptCursors = Schema.decodeUnknownOption(keptCursorsSchema);

const HELD_MARK = "held";

const heldKeysSchema = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Schema.Array(Schema.String)),
);

const decodeHeldKeys = Schema.decodeUnknownOption(heldKeysSchema);

type HeldReads = typeof heldKeysSchema.Type;

const heldReadsDecoded = new WeakMap<object, HeldReads>();

function heldReads<Row extends object>(synced: SyncedCollection<Row, string>): HeldReads {
  const value = synced.mark(HELD_MARK)?.value;
  const decoded = Predicate.isObject(value) ? heldReadsDecoded.get(value) : undefined;

  if (decoded !== undefined) return decoded;
  const reads = Option.getOrElse(decodeHeldKeys(value), (): HeldReads => ({}));

  if (Predicate.isObject(value)) heldReadsDecoded.set(value, reads);

  return reads;
}

function keptCursors<Row extends object>(
  synced: SyncedCollection<Row, string>,
  kept: KeptRead<Row>,
): KeptCursors {
  return Option.getOrElse(decodeKeptCursors(synced.mark(kept.name)?.value), () => ({}));
}

function cursorMark<Row extends object>(
  synced: SyncedCollection<Row, string>,
  kept: KeptRead<Row> | undefined,
  how: Answered,
): readonly CollectionMark[] {
  if (!synced.kept || kept === undefined || how.cursor === undefined) return [];

  return [
    {
      name: kept.name,
      value: { ...keptCursors(synced, kept), [kept.workspace ?? NO_WORKSPACE]: how.cursor },
    },
  ];
}

function heldKeys<Row extends object>(
  synced: SyncedCollection<Row, string>,
  kept: KeptRead<Row>,
): readonly string[] | undefined {
  return heldReads(synced)[kept.name]?.[kept.workspace ?? NO_WORKSPACE];
}

function behindOf<Row, Change>(read: PoolRead<Row, Change>): RestoredBehind<Row> | undefined {
  return read.restores === true ? undefined : read.restores;
}

function inHeldOrder<Row, Change>(
  read: PoolRead<Row, Change>,
  rows: readonly Row[],
): readonly Row[] {
  const { ranks } = read;
  const leads = behindOf(read)?.leads;

  if (ranks === undefined && leads === undefined) return rows;

  const keyed = rows.map((row) => ({
    row,
    after: leads === undefined || leads(row) ? 0 : 1,
    rank: ranks?.(row) ?? 0,
  }));

  return keyed
    .toSorted((one, other) => one.after - other.after || one.rank - other.rank)
    .map(({ row }) => row);
}

function leadsIn<Row, Change>(read: PoolRead<Row, Change>, row: Row): boolean {
  const leads = behindOf(read)?.leads;

  return leads === undefined ? read.ranks?.(row) === Number.NEGATIVE_INFINITY : leads(row);
}

function leadsFirst<Row, Change>(read: PoolRead<Row, Change>, rows: readonly Row[]): boolean {
  const trails = rows.findIndex((row) => !leadsIn(read, row));

  return trails === -1 || !rows.slice(trails).some((row) => leadsIn(read, row));
}

function heldListed<Row>(reads: HeldReads, kept: KeptRead<Row>, keys: readonly string[]) {
  const workspace = kept.workspace ?? NO_WORKSPACE;

  return { ...reads, [kept.name]: { ...reads[kept.name], [workspace]: keys } };
}

function relistedMark<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  upserted: ReadonlyMap<string, Row>,
): readonly CollectionMark[] {
  if (!rows.synced.kept) return [];
  const standing = heldReads(rows.synced);
  let reads = standing;

  for (const { read } of rows.reads) {
    const kept = read.restores === undefined ? undefined : keptOf(read.kept);
    const keys = kept === undefined ? undefined : heldKeys(rows.synced, kept);

    if (kept === undefined || keys === undefined) continue;
    const listed = new Set(keys);

    const turned = [...upserted].filter(([key, row]) => {
      const was = rows.synced.row(key);

      return listed.has(key) && was !== undefined && leadsIn(read, was) !== leadsIn(read, row);
    });

    if (turned.length === 0) continue;
    const moved = new Set(turned.map(([key]) => key));

    const turnedTo = (leading: boolean) =>
      turned.flatMap(([key, row]) => (leadsIn(read, row) === leading ? [key] : []));

    reads = heldListed(reads, kept, [
      ...turnedTo(true),
      ...keys.filter((key) => !moved.has(key)),
      ...turnedTo(false),
    ]);
  }

  return reads === standing ? [] : [{ name: HELD_MARK, value: reads }];
}

function heldMark<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  kept: KeptRead<Row>,
  read: PoolRead<Row, Change>,
  next: ReadonlySet<string>,
  current: (key: string) => Row | undefined,
): readonly CollectionMark[] {
  const held = [...next].flatMap((key) => current(key) ?? []);
  const was = heldKeys(rows.synced, kept);

  const newestReadFromRows = behindOf(read)?.newest !== undefined;

  if (newestReadFromRows && was?.length === held.length) {
    const standing = was.flatMap((key) => (next.has(key) ? (current(key) ?? []) : []));

    if (standing.length === held.length && leadsFirst(read, standing)) return [];
  }

  const keys = cut(kept, inHeldOrder(read, held)).map((row) => rows.kind.key(row));

  if (was?.length === keys.length && keys.every((key, place) => was[place] === key)) return [];

  return [{ name: HELD_MARK, value: heldListed(heldReads(rows.synced), kept, keys) }];
}

function keyedBy<Row extends object, Change>(
  kind: RowKind<Row, Change>,
  rows: readonly Row[],
): Map<string, Row> {
  return new Map(rows.map((row) => [kind.key(row), row]));
}

function loadedFrom<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  store: RowsStore,
): Effect.Effect<KeptLoad | undefined> {
  const kept = keptOf(holding.read.kept);

  if (kept === undefined || kept.row === ROWS_IN_COLLECTION) return Effect.undefined;
  const fits = Schema.is(kept.row);

  return Effect.flatMap(
    store.loaded({ read: kept.name, kind: kept.kind, workspace: kept.workspace }),
    (load) => {
      if (load === undefined || !load.rows.every(fits)) return Effect.undefined;
      const keyed = keyedBy(rows.kind, load.rows);
      const synced = rows.synced.held();
      holding.reported = keyed;

      return Effect.as(
        answeredWhole(
          rows,
          holding,
          new Map([...keyed].filter(([key]) => !synced.has(key))),
          new Set(keyed.keys()),
        ),
        load,
      );
    },
  );
}

function cut<Row>(kept: KeptRead<Row>, all: readonly Row[]): readonly Row[] {
  const { bound, keeps } = kept;
  const rows = keeps === undefined ? all : all.filter(keeps);

  if (bound === undefined) return rows;
  let used = 0;

  for (const [at, row] of rows.entries()) {
    used += bound.size(row);

    if (used > bound.within) return rows.slice(0, at);
  }

  return rows;
}

function reported<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  kept: KeptRead<Row>,
  { cursor, gone }: Answered,
): KeptAnswer {
  const named = { read: kept.name, kind: kept.kind, workspace: kept.workspace, cursor };

  if (holding.unrestored && gone !== undefined) {
    return { ...named, cursor: undefined, ...unreportedOf(rows, holding) };
  }

  if (kept.bound === undefined && kept.keeps === undefined && !holding.reportsWhole) {
    return { ...named, ...unreportedOf(rows, holding) };
  }

  const synced = rows.synced.held();
  const all = [...holding.held].flatMap((key) => synced.get(key) ?? []);
  const keptRows = cut(kept, inHeldOrder(holding.read, all));
  const next = new Map(keptRows.map((row) => [rows.kind.key(row), row]));
  const changes = rowChanges(holding.reported, next);
  holding.reported = next;
  holding.reportsWhole = false;
  holding.unrestored = false;
  holding.unreported.clear();

  return {
    ...named,
    upserted: changes.flatMap((change) =>
      change.type === "delete" ? [] : [{ key: rows.kind.key(change.value), row: change.value }],
    ),
    deleted: changes.flatMap((change) => (change.type === "delete" ? [change.key] : [])),
    held: { every: [...next.keys()] },
  };
}

function unreportedOf<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
): Pick<KeptAnswer, "upserted" | "deleted" | "held"> {
  const synced = rows.synced.held();
  const upserted: KeptRow[] = [];
  const deleted: string[] = [];
  const appended: string[] = [];
  const ahead: string[] = [];
  const leads = behindOf(holding.read)?.leads;

  const placed = (key: string, row: Row, was: Row | undefined): void => {
    if (leads === undefined) {
      if (was === undefined) appended.push(key);

      return;
    }

    const leading = leads(row);

    if (was !== undefined && leads(was) === leading) return;

    if (leading) ahead.push(key);
    else appended.push(key);
  };

  for (const key of holding.unreported) {
    const row = holding.held.has(key) ? synced.get(key) : undefined;
    const was = holding.reported.get(key);

    if (row === undefined) {
      if (was !== undefined) deleted.push(key);
      holding.reported.delete(key);
      continue;
    }

    if (was !== undefined && Equal.equals(was, row)) continue;

    placed(key, row, was);
    upserted.push({ key, row });
    holding.reported.set(key, row);
  }

  holding.unreported.clear();

  return { upserted, deleted, held: ahead.length === 0 ? { appended } : { appended, ahead } };
}

function keptRowsIn<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  window: () => FirstWindow,
): Effect.Effect<ReadonlyMap<string, Row>> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(Effect.sync(window), (made) =>
        Effect.promise(() => made.cleanup()),
      );

      yield* Effect.promise(() => query.preload());

      return new Map(
        query.toArray.map((each) => {
          const row = placedRow(rows.synced.collection, each);

          return [rows.kind.key(row), row] as const;
        }),
      );
    }),
  );
}

function placedWhole<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  keys: readonly string[],
): Effect.Effect<ReadonlyMap<string, Row>> {
  return Effect.uninterruptibleMask((restore) =>
    Effect.suspend(() => {
      const loading = rows.whole;

      if (loading !== undefined) {
        return restore(
          Effect.flatMap(Deferred.await(loading), (placed) =>
            placed
              ? Effect.sync(() => pickedOf(rows.synced.collection.base, keys))
              : placedWhole(rows, keys),
          ),
        );
      }

      const made = Deferred.makeUnsafe<boolean>();
      const collection = rows.synced.collection;

      rows.whole = made;

      const whole = () =>
        createLiveQueryCollection({
          query: (q) => q.from({ row: collection }),
          startSync: true,
          gcTime: 0,
        });

      return Effect.onExit(restore(keptRowsIn(rows, whole)), (exit) => {
        if (Exit.isFailure(exit)) rows.whole = undefined;

        return Deferred.succeed(made, Exit.isSuccess(exit));
      });
    }),
  );
}

function adoptedIn<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  keys: readonly string[],
  loaded: ReadonlyMap<string, Row>,
  adopting: readonly string[] = keys,
): void {
  const restored = adopting.flatMap((key) => loaded.get(key) ?? []);
  const adopted = new Set(rows.synced.adopt(restored));
  const since = [...holding.held].filter((key) => !adopted.has(key));
  holding.held = new Set([
    ...keys.filter((key) => adopted.has(key) || holding.held.has(key)),
    ...since,
  ]);
}

interface RestoreSource<Row> {
  readonly keys: readonly string[];
  readonly read: (part: readonly string[]) => Effect.Effect<ReadonlyMap<string, Row> | undefined>;
  readonly placed: (
    loaded: ReadonlyMap<string, Row>,
    part: readonly string[],
  ) => Effect.Effect<void>;
  readonly newest: Effect.Effect<readonly string[] | undefined> | undefined;
  readonly whole: Effect.Effect<void>;
  readonly inParts: boolean;
}

type PartTaken<Row> = (
  part: readonly string[],
) => Effect.Effect<ReadonlyMap<string, Row> | undefined>;

function leadingTaken<Row>(
  keys: readonly string[],
  took: PartTaken<Row>,
  leads: (row: Row) => boolean,
): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    for (let at = 0; at < keys.length; at += RESTORED_PART) {
      if (at > 0) yield* Effect.yieldNow;
      const part = keys.slice(at, at + RESTORED_PART);
      const loaded = yield* took(part);

      if (loaded === undefined) return false;

      const trails = part.some((key) => {
        const row = loaded.get(key);

        return row !== undefined && !leads(row);
      });

      if (trails) return true;
    }

    return true;
  });
}

function takenInParts<Row>(
  left: () => readonly string[],
  took: PartTaken<Row>,
  whole: Effect.Effect<void>,
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const keys = left();

    for (let at = 0; at < keys.length; at += RESTORED_PART) {
      if (at > 0) yield* Effect.yieldNow;

      if ((yield* took(keys.slice(at, at + RESTORED_PART))) === undefined) return yield* whole;
    }
  });
}

function startedOnce(
  rest: Effect.Effect<void>,
): Effect.Effect<Effect.Effect<void>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const done = yield* Deferred.make<void>();
    let started = false;

    const start = Effect.suspend(() => {
      if (started) return Effect.void;
      started = true;

      return Effect.forkIn(
        Effect.flatMap(Effect.exit(rest), (exit) => Deferred.done(done, exit)),
        scope,
      );
    });

    return Effect.andThen(start, Deferred.await(done));
  });
}

function restoredBehind<Row extends object, Change>(
  holding: Holding<Row, Change>,
  source: RestoreSource<Row>,
  behind: RestoredBehind<Row>,
): Effect.Effect<Effect.Effect<void>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { keys, read, placed, whole } = source;
    const known = new Set(keys);
    const taken = new Set<string>();

    const took: PartTaken<Row> = (part) =>
      Effect.flatMap(read(part), (loaded) => {
        if (loaded === undefined) return Effect.undefined;

        for (const key of part) taken.add(key);

        return Effect.as(placed(loaded, part), loaded);
      });

    if (behind.leads !== undefined && !(yield* leadingTaken(keys, took, behind.leads))) {
      return yield* Effect.as(whole, Effect.void);
    }

    const newest = source.newest === undefined ? [] : yield* source.newest;

    if (newest === undefined) return yield* Effect.as(whole, Effect.void);

    const named = [...new Set([...(behind.with?.(keys) ?? []), ...newest])].filter(
      (key) => known.has(key) && !taken.has(key),
    );

    if (named.length > 0 && (yield* took(named)) === undefined) {
      return yield* Effect.as(whole, Effect.void);
    }

    const left = () => keys.filter((key) => !taken.has(key) && !holding.held.has(key));

    return yield* startedOnce(source.inParts ? takenInParts(left, took, whole) : whole);
  });
}

function pickedOf<Row>(
  loaded: Pick<ReadonlyMap<string, Row>, "get">,
  part: readonly string[],
): ReadonlyMap<string, Row> {
  return new Map(
    part.flatMap((key) => {
      const row = loaded.get(key);

      return row === undefined ? [] : [[key, row] as const];
    }),
  );
}

function newestIn<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  held: ReadonlySet<string>,
  { by, limit }: NewestRows<keyof Row & string>,
  asked = limit,
): Effect.Effect<readonly string[] | undefined> {
  const orderBy: LoadSubsetOptions["orderBy"] = [
    {
      expression: new IR.PropRef([by]),
      compareOptions: { direction: "desc", nulls: "first", stringSort: "lexical" },
    },
  ];

  return Effect.flatMap(rows.synced.read({ orderBy, limit: asked }), (loaded) => {
    if (loaded === undefined) return Effect.undefined;
    const found = [...loaded.keys()].filter((key) => held.has(key));

    return found.length >= limit || loaded.size < asked
      ? Effect.succeed(found.slice(0, limit))
      : newestIn(rows, held, { by, limit }, asked * 2);
  });
}

function keptRestored<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  kept: KeptRead<Row>,
  behind: RestoredBehind<Row> | undefined,
): Effect.Effect<Effect.Effect<void>, never, Scope.Scope> {
  const keys = heldKeys(rows.synced, kept) ?? [];

  if (keys.length === 0) return Effect.succeed(Effect.void);

  const restoredWhole = Effect.map(placedWhole(rows, keys), (loaded) =>
    adoptedIn(rows, holding, keys, loaded),
  );

  if (behind === undefined) return Effect.as(restoredWhole, Effect.void);
  const { byKeys } = rows.kind;

  return restoredBehind(
    holding,
    {
      keys,
      read: (part) =>
        byKeys === undefined
          ? Effect.map(placedWhole(rows, keys), (loaded) => pickedOf(loaded, part))
          : rows.synced.read(byKeys(part)),
      placed: (loaded, part) => Effect.sync(() => adoptedIn(rows, holding, keys, loaded, part)),
      newest:
        behind.newest === undefined ? undefined : newestIn(rows, new Set(keys), behind.newest),
      whole: Effect.asVoid(restoredWhole),
      inParts: byKeys !== undefined,
    },
    behind,
  );
}

function placedFromStore<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  loaded: ReadonlyMap<string, Row>,
): Effect.Effect<void> {
  return Effect.suspend(() => {
    const synced = rows.synced.held();
    const standing = [...loaded].filter(([key]) => !rows.synced.deleted(key));
    const taken = new Map(standing.filter(([key]) => !synced.has(key)));

    for (const [key, row] of standing) {
      holding.reported.set(key, row);
      holding.held.add(key);
    }

    const written = rows.synced.patch(taken, []);
    unreported(rows, written);

    return redrawn(holdersOf(rows.reads, written, holding), written);
  });
}

function storedRestored<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  store: RowsStore,
  behind: RestoredBehind<Row> | undefined,
): Effect.Effect<
  { readonly load: KeptLoad | undefined; readonly restored: Effect.Effect<void> },
  never,
  Scope.Scope
> {
  const kept = keptOf(holding.read.kept);
  const { held, keyed } = store;

  const loadedWhole = Effect.map(loadedFrom(rows, holding, store), (load) => ({
    load,
    restored: Effect.void,
  }));

  if (
    kept === undefined ||
    kept.row === ROWS_IN_COLLECTION ||
    behind === undefined ||
    held === undefined ||
    keyed === undefined
  ) {
    return loadedWhole;
  }

  const name = { read: kept.name, kind: kept.kind, workspace: kept.workspace };
  const fits = Schema.is(kept.row);

  const read = (part: readonly string[]) =>
    Effect.map(keyed(name, part), (found) =>
      found === undefined || !found.every(fits) ? undefined : keyedBy(rows.kind, found),
    );

  return Effect.flatMap(held(name), (stored) => {
    if (stored === undefined) return loadedWhole;
    const { keys, cursor } = stored;

    return Effect.map(
      restoredBehind(
        holding,
        {
          keys,
          read,
          placed: (loaded) => placedFromStore(rows, holding, loaded),
          newest: undefined,
          whole: Effect.flatMap(store.loaded(name), (load) => {
            const loaded = load?.rows.every(fits) === true ? load.rows : undefined;

            if (loaded !== undefined)
              return placedFromStore(rows, holding, keyedBy(rows.kind, loaded));

            return Effect.sync(() => {
              holding.unrestored = true;
            });
          }),
          inParts: true,
        },
        behind,
      ),
      (restored) => ({ load: { rows: [], cursor }, restored }),
    );
  });
}

function stood<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  read: PoolRead<Row, Change>,
  store: RowsStore | undefined,
): Effect.Effect<HeldRows<Row, Change>, never, Scope.Scope> {
  const release = (holding: Holding<Row, Change>) =>
    Effect.sync(() => {
      rows.reads.delete(holding);
      rows.eased();

      if (rows.synced.kept) return;
      const next = new Map(rows.synced.held());

      for (const key of holding.held) {
        if (heldByAny(rows.reads, key)) continue;
        next.delete(key);
        rows.takenAt.delete(key);
      }

      unreported(rows, rows.synced.take(next));
    });

  const acquired = Effect.acquireRelease(
    Effect.sync(() => {
      const holding: Holding<Row, Change> = {
        read,
        held: new Set(),
        adopted: new Set(),
        reported: new Map(),
        reportsWhole: true,
        unrestored: false,
        unreported: new Set(),
        showsAll: rows.synced.kept && read.owns === true && read.restores === undefined,
      };

      rows.reads.add(holding);
      adopted(
        rows,
        rows.standing.flatMap((write) => (write.laidBack ? write.keys : [])),
      );

      return holding;
    }),
    release,
  );

  const rowsStore =
    rows.kind.stored === undefined || rows.kind.keptOffDisk === true ? store : undefined;

  const restoring = read.restores === undefined ? undefined : keptOf(read.kept);
  const behind = read.restores === true ? undefined : read.restores;

  if (keptOf(read.kept)?.name === HELD_MARK) {
    return Effect.die(new Error("A kept read cannot be named as the pool's held-keys mark."));
  }

  return Effect.map(
    Effect.flatMap(acquired, (holding) =>
      Effect.map(
        rows.synced.kept
          ? Effect.map(
              restoring === undefined
                ? Effect.succeed(Effect.void)
                : keptRestored(rows, holding, restoring, behind),
              (restored) => ({ load: undefined, restored }),
            )
          : rowsStore === undefined
            ? Effect.succeed({ load: undefined, restored: Effect.void })
            : storedRestored(rows, holding, rowsStore, behind),
        ({ load, restored }) => ({ holding, load, restored }),
      ),
    ),
    ({ holding, load, restored }): HeldRows<Row, Change> => {
      const keptRead = keptOf(read.kept);

      const marked =
        keptRead === undefined
          ? undefined
          : keptCursors(rows.synced, keptRead)[keptRead.workspace ?? NO_WORKSPACE];

      const unrestorable =
        rows.synced.kept &&
        restoring !== undefined &&
        heldKeys(rows.synced, restoring) === undefined;

      const stored = unrestorable ? undefined : rows.synced.kept ? marked : load?.cursor;

      return {
        answer: (answered, how = {}) => {
          const { held, gone, at } = how;

          const committed = (
            keyed: ReadonlyMap<string, Row>,
            taken: ReadonlyMap<string, Row>,
            laid: readonly string[],
          ): Effect.Effect<readonly string[]> => {
            const whole = new Set(held ?? keyed.keys());

            const heldNext = (): ReadonlySet<string> => {
              if (gone === undefined) return whole;
              const left = new Set(gone);

              return new Set([...holding.held, ...keyed.keys()].filter((key) => !left.has(key)));
            };

            const current = (key: string): Row | undefined => {
              const takenAt = rows.takenAt.get(key);
              const stale = at !== undefined && takenAt !== undefined && takenAt > at;

              return (stale ? undefined : taken.get(key)) ?? rows.synced.row(key);
            };

            const marks = [
              ...cursorMark(rows.synced, keptRead, how),
              ...(rows.synced.kept && restoring !== undefined
                ? heldMark(rows, restoring, read, heldNext(), current)
                : []),
            ];

            if (gone !== undefined) return movedOnly(rows, holding, keyed, gone, at, marks);

            return answeredWhole(rows, holding, taken, whole, marks, laid);
          };

          return Effect.andThen(
            restored,
            Effect.uninterruptibleMask((restore) =>
              Effect.suspend(() => {
                const keyed = new Map(answered.map((row) => [rows.kind.key(row), row]));
                const taken = gone === undefined ? newer(rows, keyed, at) : keyed;
                const laying = gone === undefined ? laidAhead(rows, taken, at) : Effect.succeed([]);

                return Effect.flatMap(laying, (laid) =>
                  Effect.suspend(() => {
                    const settled = laid.length === 0 ? taken : stillTaken(rows, taken, at);
                    const drawn = committed(keyed, settled, laid);

                    if (rowsStore === undefined || keptRead === undefined || rows.synced.kept)
                      return restore(drawn);
                    const answer = reported(rows, holding, keptRead, how);

                    return Effect.andThen(rowsStore.answered(answer), drawn);
                  }),
                );
              }),
            ),
          );
        },
        holds: (key) => shows(holding, key),
        rows: () => shown(holding).flatMap((key) => drawnRow(rows, key) ?? []),
        row: (key) =>
          holding.held.has(key) || holding.adopted.has(key) ? drawnRow(rows, key) : undefined,
        pending: () => shown(holding).filter((key) => standingOver(rows, key)),
        synced: () => {
          const synced = rows.synced.held();

          return [...holding.held].flatMap((key) => synced.get(key) ?? []);
        },
        standing: () => rows.standing.map((write) => write.change),
        stored,
        loaded: rows.synced.kept ? stored !== undefined : load !== undefined,
        onDisk: rows.synced.kept,
        restored,
        accepted: Effect.suspend(rows.synced.accepted),
        unrestored: () => holding.unrestored,
      };
    },
  );
}

function takenInPlace<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holdings: readonly Holding<Row, Change>[],
  keys: readonly string[],
  taken: Change,
): Effect.Effect<void> {
  return Effect.suspend(() => {
    const held = rows.synced.held();
    const upserted = new Map<string, Row>();
    const deleted = new Set<string>();
    const beside: Holding<Row, Change>[] = [];

    const current = (key: string): Row | undefined =>
      deleted.has(key) ? undefined : (upserted.get(key) ?? rows.synced.row(key));

    const taking = (key: string): boolean =>
      upserted.has(key) || (held.has(key) && !deleted.has(key));

    for (const holding of holdings) {
      if (keys.some((key) => holding.read.beside?.shows(key) === true)) beside.push(holding);

      for (const key of keys) {
        if (!holding.showsAll && !holding.held.has(key) && !holding.adopted.has(key)) continue;
        const drawn = rows.kind.drawn(taken, current(key));

        if (drawn === ROW_GONE) {
          upserted.delete(key);
          deleted.add(key);
          rows.takenAt.delete(key);
        } else if (drawn !== undefined) {
          deleted.delete(key);
          upserted.set(key, drawn);
        }

        if (holding.held.has(key) || !taking(key)) continue;
        holding.held.add(key);
        holding.unreported.add(key);
      }
    }

    for (const holding of beside) holding.read.beside?.take(taken);

    return Effect.andThen(redrawn(beside, keys), patchedAndDrawn(rows, upserted, [...deleted]));
  });
}

function answeredAnywhere<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  key: string,
): boolean {
  return [...rows.reads].some(
    (holding) => holding.held.has(key) || holding.read.beside?.shows(key) === true,
  );
}

function movesShown<Row extends object, Change>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  write: Standing<Change>,
): boolean {
  return write.keys.some((key) => {
    if (!shows(holding, key)) return false;
    const synced = rows.synced.row(key);

    if (synced === undefined) return true;

    return (
      rows.kind.drawn(write.change, synced) !== undefined ||
      rows.kind.drawn(write.change, drawnRow(rows, key, write)) !== undefined
    );
  });
}

function confirmedOn<Row extends object, Change, Answer>(
  rows: KindRows<Row, Change>,
  holding: Holding<Row, Change>,
  write: Standing<Change>,
  written: Written<Change, Answer>,
  earlier: Effect.Effect<void>,
): Effect.Effect<void> {
  const wait = holding.read.confirmation();

  if (wait !== undefined && written.txid !== undefined && movesShown(rows, holding, write)) {
    return wait(written.txid);
  }

  const taken = takenInPlace(rows, [holding], write.keys, written.taken ?? write.change);

  if (written.carried === undefined) return taken;

  return Effect.andThen(written.carried, Effect.andThen(earlier, taken));
}

function lapsed(queue: Queue, entry: QueuedEntry): Effect.Effect<boolean> {
  const replayedForMs = queue.options?.replayedForMs ?? QUEUED_WRITE_REPLAYED_FOR_MS;

  return Effect.map(Clock.currentTimeMillis, (now) => now - entry.laidAt >= replayedForMs);
}

function lapsedAtRestore(queue: Queue, entry: QueuedEntry): Effect.Effect<void> {
  const outbox = queue.options?.store?.outbox;
  const removed = outbox === undefined ? Effect.void : outbox.removed(entry);

  return Effect.andThen(removed, queue.options?.replayRefused ?? Effect.void);
}

function resent(queue: Queue): Effect.Effect<void> {
  return queue.lock.withPermits(1)(
    Effect.gen(function* () {
      for (;;) {
        const next = queue.waiting[0];

        if (next === undefined) return;
        const retried = yield* next.retried;

        if (retried === RETRIED.UNANSWERED) return;

        if (retried === RETRIED.BEHIND) {
          if (queue.waiting[0] === next) return;
          continue;
        }

        yield* movedTo(
          queue,
          queue.waiting.filter((each) => each !== next),
        );

        if (retried === RETRIED.REFUSED || retried === RETRIED.LAPSED) {
          yield* queue.options?.replayRefused ?? Effect.void;
        }
      }
    }),
  );
}

type RowsOf = <Row extends object, Change>(
  kind: RowKind<Row, Change>,
) => Effect.Effect<KindRows<Row, Change>>;

interface LaidBeside<Input, Answer> {
  readonly keys: readonly string[];
  readonly lastWrites: Map<string, Turn>;
  readonly lay: Effect.Effect<void>;
  readonly unlay: Effect.Effect<void>;
  readonly redrawn: (input: Input) => Effect.Effect<void>;
  readonly confirmed: (answer: Answer) => Effect.Effect<void>;
}

function withStanding<Change>(
  standing: readonly Standing<Change>[],
  write: Standing<Change>,
): Standing<Change>[] {
  const fresh = write.laidBack ? standing.findIndex((each) => each.early?.now === true) : -1;

  return fresh === -1
    ? [...standing, write]
    : [...standing.slice(0, fresh), write, ...standing.slice(fresh)];
}

function laidBeside<Row extends object, Change, Input, Answer>(
  rows: KindRows<Row, Change>,
  beside: BesideChange<Row, Change, Input, Answer>,
  input: Input,
  laidBack: boolean,
  early: { now: boolean },
): LaidBeside<Input, Answer> {
  const keys = [...new Set(beside.keys(input))];
  const write: Standing<Change> = { keys, change: beside.change(input), laidBack, early };
  const laid = { now: false };

  return {
    keys,
    lastWrites: rows.lastWrites,
    lay: Effect.suspend(() => {
      if (laid.now) return Effect.void;
      laid.now = true;

      return movedBy(rows, keys, () => {
        rows.standing = withStanding(rows.standing, write);
        adopted(rows, keys);
      });
    }),
    unlay: Effect.suspend(() => {
      if (!laid.now) return Effect.void;
      laid.now = false;

      return movedBy(rows, keys, () => {
        rows.standing = rows.standing.filter((each) => each !== write);
        unadopted(rows, keys);
      });
    }),
    redrawn: (next) =>
      movedBy(rows, keys, () => {
        write.change = beside.change(next);
      }),
    confirmed: (answer) =>
      Effect.gen(function* () {
        if (beside.settled === true) return;

        yield* Effect.forEach(
          holdersOf(rows.reads, keys),
          (holding) =>
            confirmedOn(
              rows,
              holding,
              write,
              { answer, txid: beside.confirmedBy(answer) },
              Effect.void,
            ),
          { concurrency: "unbounded", discard: true },
        );
        yield* rows.synced.accepted();
      }),
  };
}

function written<Row extends object, Change, Input, Answer>(
  rows: KindRows<Row, Change>,
  queue: Queue,
  declaration: WriteDeclaration<Row, Change, Input, Answer>,
  input: Input,
  rowsOf: RowsOf,
  restored?: QueuedEntry,
): Effect.Effect<Answer> {
  const interrupted = { undo: Effect.void };

  return Effect.gen(function* () {
    const { reset } = queue;
    const key = restored?.key ?? (queue.options?.mintKey ?? uuidv7)();
    const departed = () => Deferred.isDoneUnsafe(reset);

    const untilReset = (step: Effect.Effect<void>) =>
      Effect.suspend(() =>
        departed() ? Effect.void : Effect.raceFirst(step, Deferred.await(reset)),
      );

    const keys = [...new Set(declaration.keys(input))];
    const plan = declaration.queue;

    const asked =
      restored === undefined && plan?.coalesced !== undefined
        ? Result.getOrUndefined(Schema.encodeResult(plan.input)(input))
        : undefined;

    const current = { input };
    const stood = restored === undefined ? queue.options?.store?.stood : undefined;
    const early = { now: stood !== undefined };

    const besides = yield* Effect.forEach(declaration.beside?.(input) ?? [], (each) =>
      each((beside) =>
        Effect.map(rowsOf(beside.kind), (besideRows) =>
          laidBeside(besideRows, beside, input, restored !== undefined, early),
        ),
      ),
    );

    const write: Standing<Change> = {
      keys,
      change: declaration.change(input),
      laidBack: restored !== undefined,
      early,
    };

    const shown = { now: false };

    const drawnOn = Effect.suspend(() => {
      if (shown.now) return Effect.void;
      shown.now = true;

      return Effect.andThen(
        movedBy(rows, keys, () => {
          rows.standing = withStanding(rows.standing, write);
          adopted(rows, keys);
        }),
        Effect.forEach(besides, (beside) => beside.lay, { discard: true }),
      );
    });

    const undrawn = Effect.suspend(() => {
      if (!shown.now) return Effect.void;
      shown.now = false;

      return Effect.andThen(
        movedBy(rows, keys, () => {
          rows.standing = rows.standing.filter((each) => each !== write);
          unadopted(rows, keys);
        }),
        Effect.forEach(besides, (beside) => beside.unlay, { discard: true }),
      );
    });

    if (stood !== undefined) {
      interrupted.undo = undrawn;
      yield* drawnOn;
      yield* stood;
      early.now = false;
    }

    const joined = yield* Effect.uninterruptible(
      Effect.suspend(() => {
        const joining =
          plan === undefined || asked === undefined
            ? undefined
            : joinedBy(rows, queue, plan.name, keys)?.joined({ input: asked });

        if (joining === undefined) return Effect.undefined;
        interrupted.undo = Effect.void;

        return Effect.as(Effect.andThen(joining.redrawn, undrawn), joining);
      }),
    );

    if (joined !== undefined) {
      // SAFETY: a waiting write is joined only by a write of its own declaration, named alike, so it answers that declaration's answer.
      return yield* joined.answered as Effect.Effect<Answer>;
    }

    const askedAs = queue.options?.holder?.();
    const stillAsked = () => !departed() && queue.options?.holder?.() === askedAs;

    const laidAt = restored?.laidAt ?? (yield* Clock.currentTimeMillis);

    const entry =
      plan === undefined || queue.options === undefined
        ? undefined
        : Result.getOrUndefined(
            Result.map(Schema.encodeResult(plan.input)(input), (kept) => ({
              name: plan.name,
              key,
              input: kept,
              laidAt,
            })),
          );

    const outbox = queue.options?.store?.outbox;
    const out = { kept: false };

    const keep = Effect.suspend(() => {
      if (outbox === undefined || entry === undefined) return Effect.void;
      out.kept = true;

      return restored === undefined ? outbox.added(entry) : Effect.void;
    });

    const unkeep = Effect.suspend(() => {
      if (outbox === undefined || entry === undefined || !out.kept) return Effect.void;

      return Effect.andThen(
        outbox.removed(entry),
        Effect.sync(() => {
          out.kept = false;
        }),
      );
    });

    if (stood !== undefined) interrupted.undo = Effect.andThen(undrawn, unkeep);
    yield* keep;

    const turnsOn = [
      { keys, lastWrites: rows.lastWrites },
      ...besides.map((beside) => ({ keys: beside.keys, lastWrites: beside.lastWrites })),
    ];

    const before = [
      ...new Set(
        turnsOn.flatMap(({ keys, lastWrites }) => keys.flatMap((key) => lastWrites.get(key) ?? [])),
      ),
    ];

    const heard = yield* Deferred.make<Answer>();

    const turn: Turn = {
      answered: yield* Deferred.make<void>(),
      reached: yield* Deferred.make<void>(),
      dropped: yield* Deferred.make<void>(),
      before,
    };

    for (const { keys, lastWrites } of turnsOn) for (const key of keys) lastWrites.set(key, turn);

    const settlingBefore = Effect.suspend(() =>
      awaitEach(
        before.filter((each) => Deferred.isDoneUnsafe(each.reached)),
        (each) => each.dropped,
      ),
    );

    const drop = Effect.suspend(() => {
      for (const { keys, lastWrites } of turnsOn) {
        for (const key of keys) if (lastWrites.get(key) === turn) lastWrites.delete(key);
      }

      turn.before = [];

      const moved = Effect.andThen(
        movedBy(rows, keys, () => {
          rows.standing = rows.standing.filter((each) => each !== write);
          unadopted(rows, keys);
        }),
        Effect.forEach(besides, (beside) => beside.unlay, { discard: true }),
      );

      return Effect.andThen(moved, Effect.sync(rows.eased));
    }).pipe(
      Effect.ensuring(
        Effect.andThen(
          Deferred.succeed(turn.reached, undefined),
          Deferred.succeed(turn.dropped, undefined),
        ),
      ),
    );

    if (restored === undefined) {
      interrupted.undo = Effect.andThen(drop, unkeep).pipe(
        Effect.ensuring(Deferred.succeed(turn.answered, undefined)),
      );
    }

    const joinable = { now: false, letGo: false, sent: restored !== undefined };

    const attempt = (waited: boolean) =>
      Effect.suspend(() => {
        joinable.now = false;
        joinable.sent = true;

        return declaration.send(current.input, { key, waited });
      });

    const sent = Effect.gen(function* () {
      yield* drawnOn;
      yield* awaitEach(before, (each) => (entry === undefined ? each.reached : each.answered));

      if (!stillAsked()) return yield* Effect.interrupt;

      if (plan !== undefined && entry !== undefined && behindWaiting()) {
        return { behind: { plan, entry } } as const;
      }

      return yield* attempt(false);
    });

    const answeredNow = Deferred.succeed(turn.answered, undefined);
    const reachedNow = Deferred.succeed(turn.reached, undefined);

    const settled = (kept: Written<Change, Answer>) =>
      untilReset(
        Effect.gen(function* () {
          const { standsAs } = kept;

          if (kept.settled !== true && standsAs !== undefined) {
            yield* movedBy(rows, keys, () => {
              write.change = standsAs;
            });
          }

          const besideSettled = Effect.forEach(
            besides,
            (beside) => Effect.andThen(beside.confirmed(kept.answer), beside.unlay),
            { concurrency: "unbounded", discard: true },
          );

          const ownSettled = Effect.gen(function* () {
            if (kept.settled === true) return Effect.void;

            yield* Effect.forEach(
              yield* confirmersOf(rows, keys, settlingBefore),
              (holding) =>
                confirmedOn(
                  rows,
                  holding,
                  write,
                  kept,
                  awaitEach(before, (each) => each.dropped),
                ),
              { concurrency: "unbounded", discard: true },
            );

            return rows.synced.accepted();
          });

          const [accepted] = yield* Effect.all([ownSettled, besideSettled], {
            concurrency: "unbounded",
          });

          yield* awaitEach(before, (each) => each.dropped);
          yield* accepted;
        }),
      ).pipe(Effect.ensuring(drop));

    const takenBack = (refused: Refused<Answer, Change>) =>
      untilReset(
        Effect.gen(function* () {
          const { taken } = refused;

          if (taken !== undefined) {
            yield* takenInPlace(rows, yield* confirmersOf(rows, keys, Effect.void), keys, taken);
            yield* rows.synced.accepted();
          }
        }),
      ).pipe(Effect.ensuring(drop));

    const answeredAhead = Effect.scoped(
      Effect.gen(function* () {
        const moved = yield* PubSub.subscribe(queue.moves);

        for (;;) {
          if (behindWaiting()) return false;

          const answered = yield* Effect.raceFirst(
            Effect.as(
              awaitEach(before, (each) => each.answered),
              true,
            ),
            Effect.as(PubSub.take(moved), false),
          );

          if (answered) return !behindWaiting();
        }
      }),
    );

    const waits = (kept: QueuedEntry, meanwhile: Answer) =>
      Effect.suspend(() => {
        const letGo = Effect.andThen(
          Effect.andThen(
            Effect.sync(() => {
              joinable.now = false;
              joinable.letGo = true;
            }),
            Effect.andThen(drop, unkeep),
          ),
          Deferred.succeed(heard, meanwhile),
        );

        joinable.now = true;

        const waiting: Waiting = {
          entry: kept,
          keys,
          turn,
          retried: Effect.gen(function* () {
            if (!(yield* answeredAhead)) return RETRIED.BEHIND;

            if (!stillAsked()) {
              yield* letGo;

              return RETRIED.LET_GO;
            }

            if (yield* lapsed(queue, kept)) {
              yield* letGo;

              return RETRIED.LAPSED;
            }

            const answered = yield* attempt(true);

            if ("refused" in answered) {
              if (answered.unanswered === true) {
                joinable.now = true;

                return RETRIED.UNANSWERED;
              }

              yield* takenBack(answered);
              yield* unkeep;
              yield* Deferred.succeed(heard, answered.refused);

              return plan?.holds?.(input) === true && restored === undefined
                ? RETRIED.TOLD
                : RETRIED.REFUSED;
            }

            yield* reachedNow;
            yield* unkeep;
            yield* FiberSet.run(queue.confirming, settled(answered));
            yield* Deferred.succeed(heard, answered.answer);

            return RETRIED.KEPT;
          }),
          letGo,
          joined: (next) => {
            const coalesced = plan?.coalesced;

            if (plan === undefined || coalesced === undefined || !joinable.now || !stillAsked()) {
              return undefined;
            }

            const asked = Result.getOrUndefined(Schema.decodeUnknownResult(plan.input)(next.input));

            if (asked === undefined) return undefined;
            const merged = coalesced(current.input, asked, { sent: joinable.sent });

            if (merged === undefined) return undefined;
            const encoded = Result.getOrUndefined(Schema.encodeResult(plan.input)(merged));

            if (encoded === undefined) return undefined;
            current.input = merged;
            waiting.entry = { ...kept, input: encoded };

            return {
              redrawn: Effect.gen(function* () {
                yield* Effect.uninterruptible(
                  Effect.suspend(() =>
                    outbox !== undefined && out.kept ? outbox.replaced(waiting.entry) : Effect.void,
                  ),
                );
                yield* movedBy(rows, keys, () => {
                  write.change = declaration.change(current.input);
                });
                yield* Effect.forEach(besides, (beside) => beside.redrawn(current.input), {
                  discard: true,
                });
                yield* movedTo(queue, queue.waiting);
              }),
              answered: Effect.gen(function* () {
                if (plan.holds?.(asked) !== true) return plan.queued(asked);
                const answer = yield* Deferred.await(heard);

                return joinable.letGo ? plan.queued(asked) : answer;
              }),
            };
          },
        };

        const ahead = queue.waiting.findIndex((each) => dependsOn(each.turn, turn));

        return movedTo(
          queue,
          ahead === -1 ? [...queue.waiting, waiting] : queue.waiting.toSpliced(ahead, 0, waiting),
        );
      });

    const room = () => queue.waiting.length < QUEUE_BOUND;
    const behindWaiting = () => queue.waiting.some((each) => dependsOn(turn, each.turn));

    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        interrupted.undo = Effect.void;

        const heardAs = (waiting: QueuedWrite<Input, Answer>) =>
          waiting.holds?.(input) === true && restored === undefined
            ? restore(Deferred.await(heard))
            : Effect.succeed(waiting.queued(input));

        if (
          plan !== undefined &&
          entry !== undefined &&
          (restored !== undefined || behindWaiting() || room())
        ) {
          if (restored !== undefined || queue.waiting.length > 0) {
            yield* drawnOn;
            yield* answeredNow;
            yield* waits(entry, plan.queued(input));

            if (restored === undefined) yield* FiberSet.run(queue.confirming, resent(queue));

            return yield* heardAs(plan);
          }
        }

        const laid = { now: false };

        return yield* Effect.gen(function* () {
          const answered = yield* Effect.onExit(restore(sent), (exit) =>
            Exit.isSuccess(exit) ? Effect.void : Effect.andThen(drop, unkeep),
          );

          if ("behind" in answered) {
            const { plan: waiting, entry: kept } = answered.behind;
            yield* waits(kept, waiting.queued(input));
            laid.now = true;
            yield* answeredNow;
            yield* FiberSet.run(queue.confirming, resent(queue));

            return yield* heardAs(waiting);
          }

          if ("refused" in answered) {
            if (
              answered.unanswered === true &&
              plan !== undefined &&
              entry !== undefined &&
              stillAsked() &&
              room()
            ) {
              yield* waits(entry, plan.queued(input));
              laid.now = true;
              yield* answeredNow;

              return yield* heardAs(plan);
            }

            yield* takenBack(answered);
            yield* unkeep;

            return answered.refused;
          }

          yield* unkeep;
          yield* FiberSet.run(queue.confirming, settled(answered));

          return answered.answer;
        }).pipe(
          Effect.ensuring(
            Effect.andThen(
              answeredNow,
              Effect.suspend(() => (laid.now ? Effect.void : reachedNow)),
            ),
          ),
        );
      }),
    );
  }).pipe(Effect.onInterrupt(() => Effect.suspend(() => interrupted.undo)));
}

function requeued(
  entries: readonly QueuedEntry[],
  writes: readonly AnyWrite[],
  outbox: OutboxStore | undefined,
  rewritten: <Row extends object, Change, Input, Answer>(
    declaration: WriteDeclaration<Row, Change, Input, Answer>,
    input: Input,
    entry: QueuedEntry,
  ) => Effect.Effect<void>,
): Effect.Effect<void> {
  const byName = new Map(
    writes.flatMap((each) =>
      each((declaration) =>
        declaration.queue === undefined ? [] : [[declaration.queue.name, each] as const],
      ),
    ),
  );

  return Effect.forEach(
    entries,
    (entry) => {
      const named = byName.get(entry.name);
      const dropped = outbox === undefined ? Effect.void : outbox.removed(entry);

      if (named === undefined) return dropped;

      return named((declaration) => {
        const plan = declaration.queue;

        if (plan === undefined) return dropped;
        const input = Result.getOrUndefined(Schema.decodeUnknownResult(plan.input)(entry.input));

        return input === undefined ? dropped : rewritten(declaration, input, entry);
      });
    },
    { discard: true },
  );
}

export function entityPool(options?: PoolOptions): Effect.Effect<EntityPool, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;

    const queue: Queue = {
      options,
      confirming: yield* FiberSet.make<void>(),
      lock: yield* Semaphore.make(1),
      moves: yield* PubSub.unbounded<void>(),
      waiting: [],
      reset: Deferred.makeUnsafe<void>(),
    };

    const watchers = new Set<() => void>();

    let moves = 0;

    const heard = () => {
      moves += 1;

      for (const watcher of watchers) watcher();
    };

    const making = new WeakMap<Map<object, unknown>, Map<object, Effect.Effect<unknown>>>();

    const memoryKinds = new Map<object, unknown>();
    const storedKinds = new WeakMap<CollectionsStore, Map<object, unknown>>();
    const indexedLater = new WeakMap<Map<object, unknown>, Deferred.Deferred<void>>();

    const laterOf = (place: KindPlace) =>
      Effect.uninterruptible(
        Effect.suspend(() => {
          const standing = indexedLater.get(place.kinds);

          if (standing !== undefined) return Effect.succeed(standing);
          const later = Deferred.makeUnsafe<void>();
          indexedLater.set(place.kinds, later);

          const drawn = Effect.exit(
            Effect.raceFirst(options?.drawn ?? Effect.void, Effect.sleep(INDEXED_UNDRAWN)),
          );

          return Effect.as(
            Effect.forkIn(
              Effect.andThen(
                drawn,
                Effect.delay(Deferred.succeed(later, undefined), INDEXED_LATER),
              ),
              place.scope,
            ),
            later,
          );
        }),
      );

    const placeOf = (stored: StoredKind | undefined): KindPlace => {
      const collections = stored === undefined ? undefined : options?.store?.collections?.();
      const keep = stored === undefined ? undefined : collections?.keep(stored);

      if (collections === undefined || keep === undefined) return { kinds: memoryKinds, scope };
      const kinds = storedKinds.get(collections) ?? new Map<object, unknown>();
      storedKinds.set(collections, kinds);

      return {
        kinds,
        scope: collections.scope,
        keep,
        rowsNow: collections.rowsNow,
        heldRows: collections.heldRows,
      };
    };

    const fork = yield* FiberSet.makeRuntime<never, void, never>();
    let uses = 0;

    const used = <Row extends object, Change>(rows: KindRows<Row, Change>) => {
      uses += 1;
      rows.used = uses;
    };

    const closing = new WeakMap<Map<object, unknown>, Map<object, Effect.Effect<void>>>();

    const dropped = (kinds: Map<object, unknown>, rows: KindRows<object, unknown>) =>
      Effect.suspend(() => {
        const closes = closing.get(kinds) ?? new Map<object, Effect.Effect<void>>();
        closing.set(kinds, closes);
        const closed = Deferred.makeUnsafe<void>();
        closes.set(rows.kind, Deferred.await(closed));
        kinds.delete(rows.kind);
        heard();

        return Scope.close(rows.scope, Exit.void).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              closes.delete(rows.kind);
              Deferred.doneUnsafe(closed, Exit.void);
            }),
          ),
        );
      });

    const released = (kinds: Map<object, unknown>, rows: KindRows<object, unknown>) =>
      Effect.suspend(() =>
        kinds.get(rows.kind) === rows && idle(rows) ? dropped(kinds, rows) : Effect.void,
      );

    const relieved = (kinds: Map<object, unknown>, fits: (held: number) => boolean) =>
      Effect.gen(function* () {
        while (!fits(heldIn(kinds))) {
          const [oldest] = kindsIn(kinds)
            .filter(idle)
            .toSorted((one, other) => one.used - other.used);

          if (oldest === undefined) return;
          yield* released(kinds, oldest);
        }
      });

    const easedIn = (place: KindPlace) => () => {
      const budget = place.heldRows;

      if (budget === undefined || heldIn(place.kinds) <= budget) return;
      fork(relieved(place.kinds, (held) => held <= budget));
    };

    const settledFor = (stored: StoredKind | undefined) =>
      stored === undefined ? Effect.void : (options?.store?.settled ?? Effect.void);

    const collectionsMade = <Row extends object, Change>(
      kind: RowKind<Row, Change>,
      place: KindPlace,
    ) =>
      Effect.gen(function* () {
        const kindScope = yield* Scope.fork(place.scope);

        const { synced, drawn } = yield* Scope.provide(kindScope)(
          Effect.gen(function* () {
            const synced = yield* syncedCollection(kind.key, place.keep);

            for (const { field, after, later } of kind.indexed ?? []) {
              const persisted =
                after === undefined
                  ? {}
                  : { options: { persistedWith: after.map((name) => [name]) } };

              const built = Effect.sync(() => {
                synced.collection.createIndex(field, { indexType: BasicIndex, ...persisted });
              });

              yield* later === undefined
                ? built
                : Effect.flatMap(laterOf(place), (indexed) =>
                    Effect.forkScoped(Effect.andThen(Deferred.await(indexed), built)),
                  );
            }

            const drawn = yield* syncedCollection(kind.key);

            return { synced, drawn };
          }),
        );

        return { kindScope, synced, drawn };
      });

    const madeRowsOf = <Row extends object, Change>(
      kind: RowKind<Row, Change>,
    ): Effect.Effect<KindRows<Row, Change>> =>
      Effect.suspend(() => {
        const place = placeOf(kind.stored);
        const { kinds } = place;
        // SAFETY: the map is keyed by the kind itself, so what it holds for `kind` is of `kind`'s row and change.
        const made = () => kinds.get(kind) as KindRows<Row, Change> | undefined;
        const standing = made();

        if (standing !== undefined) {
          used(standing);

          return Effect.succeed(standing);
        }

        const closed = closing.get(kinds)?.get(kind);

        if (closed !== undefined) return Effect.andThen(closed, madeRowsOf(kind));
        const inFlight = making.get(kinds) ?? new Map<object, Effect.Effect<unknown>>();
        making.set(kinds, inFlight);
        // SAFETY: the map is keyed by the kind itself, so what is being made for `kind` is of `kind`'s row and change.
        const pending = inFlight.get(kind) as Effect.Effect<KindRows<Row, Change>> | undefined;

        if (pending !== undefined) return pending;
        const handed = Deferred.makeUnsafe<KindRows<Row, Change>>();
        inFlight.set(kind, Deferred.await(handed));

        const makingRows = Effect.flatMap(
          collectionsMade(kind, place),
          ({ kindScope, synced, drawn }) => {
            const raced = made();

            if (raced !== undefined) return Effect.as(Scope.close(kindScope, Exit.void), raced);
            const eased = easedIn(place);

            const fresh: KindRows<Row, Change> = {
              kind,
              synced,
              drawn,
              reads: new Set(),
              standing: [],
              lastWrites: new Map(),
              takenAt: new Map(),
              heard: () => {
                drawnTaken(fresh);
                heard();
              },
              eased,
              scope: kindScope,
              used: 0,
              own: 0,
              busy: 0,
              whole: undefined,
            };

            kinds.set(kind, fresh);
            used(fresh);
            heard();

            if (!synced.kept) return Effect.succeed(fresh);

            const subscribed = [synced.collection, drawn.collection].map((collection) =>
              collection.on("subscribers:change", () => {
                used(fresh);
                eased();
              }),
            );

            return Effect.gen(function* () {
              yield* loadsHeard(fresh, kindScope);
              fresh.own = synced.collection.subscriberCount;

              yield* Scope.addFinalizer(
                kindScope,
                Effect.sync(() => {
                  for (const unsubscribed of subscribed) unsubscribed();
                }),
              );

              return fresh;
            });
          },
        );

        return Effect.onExit(makingRows, (exit) =>
          Effect.sync(() => {
            inFlight.delete(kind);
            Deferred.doneUnsafe(handed, exit);
          }),
        );
      });

    const rowsOf = <Row extends object, Change>(
      kind: RowKind<Row, Change>,
    ): Effect.Effect<KindRows<Row, Change>> =>
      Effect.andThen(settledFor(kind.stored), madeRowsOf(kind));

    const heldWindows = new WeakMap<object, Held>();

    const heldFirst = <Row extends object, Change, Window extends HeldWindow>(
      kind: RowKind<Row, Change, Window>,
      first: (rows: RowCollection<Row, string>) => Window,
      place: KindPlace,
    ) =>
      Effect.gen(function* () {
        const rows = yield* madeRowsOf(kind);
        const known = heldWindows.get(rows);
        const held = known ?? heldOf(first(rows.synced.collection), place.scope);

        if (known === undefined) {
          heldWindows.set(rows, held);
          yield* Scope.addFinalizer(
            held.scope,
            Effect.ignore(Effect.tryPromise(() => held.window.cleanup())),
          );
        }

        const ready = yield* Effect.promise(() => held.ready);
        // SAFETY: heldWindows is keyed by a kind's rows, so what it holds is the window that kind's own first built.
        const window = held.window as Window;

        if (ready) return window;

        if (heldWindows.get(rows) === held) heldWindows.delete(rows);
        yield* Scope.close(held.scope, Exit.void);

        return undefined;
      });

    const firstOf = <Row extends object, Change, Window extends HeldWindow>(
      kind: RowKind<Row, Change, Window>,
      onlyKept: boolean,
    ) =>
      Effect.gen(function* () {
        const { first, stored } = kind;

        if (first === undefined) return undefined;
        yield* settledFor(stored);
        const place = placeOf(stored);

        if (onlyKept && place.keep === undefined) return undefined;

        return yield* heldFirst(kind, first, place);
      });

    const letGoQueued = Effect.suspend(() => {
      const waiting = queue.waiting;

      if (waiting.length === 0) return Effect.void;

      return Effect.andThen(
        movedTo(queue, []),
        Effect.forEach(waiting, (each) => each.letGo, { discard: true }),
      );
    });

    const openKinds = () => {
      const collections = options?.store?.collections?.();

      return collections === undefined ? undefined : storedKinds.get(collections);
    };

    const emptied = (kinds: Map<object, unknown>, rows: KindRows<object, unknown>) =>
      Effect.gen(function* () {
        yield* movedBy(rows, [...new Set(rows.standing.flatMap((write) => write.keys))], () => {
          rows.standing = [];
        });
        rows.lastWrites.clear();
        rows.whole = undefined;
        const window = heldWindows.get(rows);
        heldWindows.delete(rows);

        if (window !== undefined) yield* Scope.close(window.scope, Exit.void);

        rows.takenAt.clear();

        for (const holding of rows.reads) {
          holding.held = new Set();
          holding.adopted = new Set();
          holding.reported.clear();
          holding.unreported.clear();
          holding.reportsWhole = true;
          holding.unrestored = false;
        }

        if (kinds !== memoryKinds || rows.reads.size === 0) return yield* dropped(kinds, rows);
        const closed = rows.scope;
        const { kindScope, synced, drawn } = yield* collectionsMade(rows.kind, { kinds, scope });
        rows.synced = synced;
        rows.drawn = drawn;
        rows.scope = kindScope;
        heard();
        yield* Scope.close(closed, Exit.void);
      });

    const departs = Effect.sync(() => {
      const left = queue.reset;
      queue.reset = Deferred.makeUnsafe<void>();
      Deferred.doneUnsafe(left, Exit.void);
    });

    const departsOnceSent = Effect.suspend(() => {
      const writing = [memoryKinds, openKinds() ?? new Map<object, unknown>()].some((kinds) =>
        kindsIn(kinds).some((rows) => rows.busy > 0),
      );

      return writing || queue.waiting.length > 0
        ? Effect.fail(new ReplicaWritesWaiting())
        : departs;
    });

    const emptiedAll = Effect.gen(function* () {
      const stored = openKinds();
      yield* letGoQueued;
      yield* options?.store?.forget ?? Effect.void;

      for (const kinds of stored === undefined ? [memoryKinds] : [stored, memoryKinds]) {
        yield* Effect.forEach(kindsIn(kinds), (rows) => emptied(kinds, rows), { discard: true });
      }
    });

    return {
      stand: (kind, read) =>
        Effect.flatMap(rowsOf(kind), (rows) => stood(rows, read, options?.store?.rows)),
      write: (declaration, input) =>
        Effect.flatMap(rowsOf(declaration.kind), (rows) =>
          Effect.suspend(() => {
            rows.busy += 1;

            return written(rows, queue, declaration, input, rowsOf);
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                rows.busy -= 1;
                rows.eased();
              }),
            ),
          ),
        ),
      collection: (kind) => Effect.map(rowsOf(kind), (rows) => rows.synced.collection),
      warm: (kind) => Effect.asVoid(firstOf(kind, true)),
      first: (kind) => firstOf(kind, false),
      relieve: Effect.suspend(() => {
        const kinds = openKinds();

        return kinds === undefined ? Effect.void : relieved(kinds, () => false);
      }),
      standing: <Row extends object, Change>(kind: RowKind<Row, Change>) => {
        // SAFETY: the map is keyed by the kind itself, so what it holds for `kind` is of `kind`'s row and change.
        const rows = placeOf(kind.stored).kinds.get(kind) as KindRows<Row, Change> | undefined;

        if (rows === undefined) return undefined;

        return {
          collection: rows.synced.collection,
          pending: pendingOf(rows),
          drawn: rows.drawn.collection,
          onDisk: rows.synced.kept,
        };
      },
      watch: (watcher) => {
        watchers.add(watcher);

        return () => {
          watchers.delete(watcher);
        };
      },
      moves: () => moves,
      row: <Row extends object, Change>(kind: RowKind<Row, Change>, key: string) => {
        // SAFETY: the map is keyed by the kind itself, so what it holds for `kind` is of `kind`'s row and change.
        const rows = placeOf(kind.stored).kinds.get(kind) as KindRows<Row, Change> | undefined;

        return rows === undefined ? undefined : drawnRow(rows, key);
      },
      rowsNow: <Row extends object, Change>(
        kind: RowKind<Row, Change>,
        window: RowWindow<keyof Row & string>,
      ) => {
        const { stored } = kind;

        if (stored === undefined) return undefined;
        const { kinds, rowsNow } = placeOf(stored);
        // SAFETY: the map is keyed by the kind itself, so what it holds for `kind` is of `kind`'s row and change.
        const rows = kinds.get(kind) as KindRows<Row, Change> | undefined;

        if (rows === undefined || rowsNow === undefined) return undefined;
        // SAFETY: a kind's table holds the rows its own collection wrote, at the version the read names.
        const found = rowsNow(stored, window) as readonly Row[] | undefined;

        return found === undefined ? undefined : windowOver(rows.synced, found, window);
      },
      queued: () => queue.waiting.map((each) => each.entry),
      queueMoves: Stream.fromPubSub(queue.moves),
      requeue: (entries, writes) =>
        requeued(entries, writes, queue.options?.store?.outbox, (declaration, input, entry) =>
          Effect.flatMap(lapsed(queue, entry), (gone) =>
            gone
              ? lapsedAtRestore(queue, entry)
              : Effect.asVoid(
                  Effect.flatMap(rowsOf(declaration.kind), (rows) =>
                    written(rows, queue, declaration, input, rowsOf, entry),
                  ),
                ),
          ),
        ),
      resend: Effect.suspend(() => resent(queue)),
      resetReplica: (queued) =>
        queued === QUEUED_ON_RESET.DISCARDED
          ? Effect.uninterruptible(Effect.andThen(departs, emptiedAll))
          : Effect.andThen(
              resent(queue),
              Effect.uninterruptible(Effect.andThen(departsOnceSent, emptiedAll)),
            ),
    };
  });
}
