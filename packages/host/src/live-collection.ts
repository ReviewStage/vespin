/**
 * live-collection.ts -- the host's TanStack DB collections: each fed, whole and by key, the rows a followed read answers, and changed over them by a write drawn the moment it is asked.
 *
 * A read the host follows answers every row it shows each time any moves
 * (`live-follow.ts`). Its collection takes each answer by key, one sync
 * transaction writing an insert, an update, or a delete for each row that
 * moved and nothing for the rest, so a reader of it hears only what moved
 * (`@repo/sync`'s `syncedCollection`, which never truncates).
 *
 * A write is drawn over a read's rows by the sync engine's pool
 * (`@repo/sync`), never here; a write the service answers with no
 * transaction stands there until the rows its read answered carry it
 * (`carriedWaits`).
 *
 * Every collection here lives for as long as the scope that made it, never
 * by TanStack's own timer (`@repo/sync`'s `KEPT_BY_SCOPE`). How long a
 * read's scope stands is its lifetime class, declared here once rather than
 * by each read: an account read (`accountReads`) stands for the signed-in
 * session, and a read a window holds (`heldReads`) stands while any window
 * holds it and among the few let go latest after. A read a window holds by
 * key is laid on its app-state slice by `heldSlice`, at the path its slice
 * declares (`HOST_READ_SLICE`).
 */

import { type FailureFacts, sameFailureFacts } from "@repo/features/failure-facts";
import type { LiveRead } from "@repo/features/live-wire";
import {
  type EntityPool,
  type FieldChange,
  keptOf,
  type ROW_GONE,
  type RowCollection,
  type RowKind,
  rowOf,
  syncedCollection,
} from "@repo/sync";
import type { WithoutVirtualProps } from "@tanstack/db";
import {
  Clock,
  Deferred,
  Duration,
  Effect,
  Equal,
  FiberMap,
  MutableHashMap,
  Option,
  Predicate,
  Queue,
  type Scope,
  Stream,
} from "effect";
import type { ReadonlyRecord } from "effect/Record";
import {
  type AppHostRead,
  type AppHostReads,
  type AppState,
  type HOST_READ_SLICE,
  type HostReadKeyPath,
  type HostReadSlice,
  type KEYS_ON,
  UNREAD,
} from "./app-state.js";
import type { HeldKeeping } from "./held-kept.js";
import { TX_WAIT_TIMEOUT } from "./live-follow.js";

/** Every row a collection, or a live query, shows now, what a standing write drew among them. */
export function rowsOf<Row extends object>(collection: {
  readonly toArray: readonly Row[];
}): WithoutVirtualProps<Row>[] {
  return collection.toArray.map((stored) => rowOf<WithoutVirtualProps<Row>, Row>(stored));
}

/**
 * `draw`, at the host's own instant, as the returned effect asks, and again
 * at the instant each draw answers the clock alone next moves what it drew,
 * for as long as the scope stands, the wait for an edge drawn since
 * replacing the wait for the one before. Note that a live query reads no
 * clock, so what moves with the clock is built here, from its rows.
 */
export function drawnAtEdges(
  draw: (at: number) => number | undefined,
): Effect.Effect<Effect.Effect<void>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const edges = yield* Queue.sliding<number | undefined>(1);

    const drawn = Effect.flatMap(Clock.currentTimeMillis, (at) =>
      Effect.asVoid(Queue.offer(edges, draw(at))),
    );

    yield* Effect.forkScoped(
      Stream.fromQueue(edges).pipe(
        Stream.switchMap((edge) =>
          edge === undefined
            ? Stream.empty
            : Stream.fromEffect(
                Effect.flatMap(Clock.currentTimeMillis, (now) =>
                  Effect.sleep(Duration.millis(Math.max(0, edge - now))),
                ),
              ),
        ),
        Stream.runForEach(() => drawn),
      ),
    );

    return drawn;
  });
}

/**
 * How long a draw that can wait waits for the changes landing beside it
 * (`drawnPerTick`). Note that it is a quarter second because the task list's
 * follow answers in bursts 26–38 ms apart and most of them within 300 ms of
 * the one before (measured live on a large account), each answer a whole
 * draw of the list and a document pushed to every window, while a change
 * another machine made already crossed the network, so a quarter second
 * more is beneath notice; at most four such draws a second follow.
 */
export const DRAW_TICK = Duration.millis(250);

/** A draw at once, and the same draw batched with every other asked within one tick. */
export interface TickDrawn {
  /** Draws now, as a write the member just made asks, standing for any draw batched meanwhile. */
  readonly drawn: Effect.Effect<void>;
  /**
   * Draws at the end of the tick the first change since the last draw opened,
   * once for every change asked within it. Note that it is a batch, never a
   * debounce: a change asked while one is due arms no later draw, so a
   * steady stream of changes still draws once a tick.
   */
  readonly soon: Effect.Effect<void>;
}

/** `draw` at once or batched per `DRAW_TICK`, a batch due when the scope closes drawing nothing. */
export function drawnPerTick(
  draw: Effect.Effect<void>,
): Effect.Effect<TickDrawn, never, Scope.Scope> {
  return Effect.map(Effect.scope, (scope) => {
    /** Whether a change asked since the last draw waits on the tick. */
    let due = false;
    /** Whether a tick is armed, which every change asked before it ends rides. */
    let armed = false;

    const drawn = Effect.suspend(() => {
      due = false;

      return draw;
    });

    const ticked = Effect.suspend(() => {
      armed = false;

      return due ? drawn : Effect.void;
    });

    const soon = Effect.suspend(() => {
      due = true;

      if (armed) return Effect.void;
      armed = true;

      return Effect.asVoid(Effect.forkIn(Effect.delay(ticked, DRAW_TICK), scope));
    });

    return { drawn, soon };
  });
}

/** A collection a followed read answers whole, and the door its answers come in by. */
export interface AnsweredCollection<Row extends object, Key extends string> {
  readonly collection: RowCollection<Row, Key>;
  /**
   * Takes the rows the read answered, whole: one sync transaction writing
   * each that moved, or none where nothing did, answering the keys it wrote.
   */
  readonly answer: (rows: readonly Row[]) => readonly Key[];
  /**
   * Takes what a write's own answer says of one row in the read's place,
   * where the read can confirm no write yet: the row as the read last
   * answered it, with the `fields` it gives laid over it. A row the read
   * never answered is left alone.
   */
  readonly confirmRow: (key: Key, fields: (row: Row) => Partial<Row>) => void;
  /** Takes a write's own answer that one row is gone in the read's place, as `confirmRow` takes a change. */
  readonly confirmGone: (key: Key) => void;
}

/** A collection of rows keyed by `getKey`, ready and empty until its read first answers, for as long as the scope stands. */
export function answeredCollection<Row extends object, Key extends string>(options: {
  readonly getKey: (row: Row) => Key;
}): Effect.Effect<AnsweredCollection<Row, Key>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const synced = yield* syncedCollection(options.getKey);
    const { collection, held, take } = synced;

    return {
      collection,
      answer: (rows: readonly Row[]) =>
        take(new Map(rows.map((row) => [options.getKey(row), row]))),
      confirmRow: (key: Key, fields: (row: Row) => Partial<Row>) => {
        const row = held().get(key);

        if (row !== undefined) take(new Map(held()).set(key, { ...row, ...fields(row) }));
      },
      confirmGone: (key: Key) => {
        if (!held().has(key)) return;
        const next = new Map(held());
        next.delete(key);
        take(next);
      },
    };
  });
}

/** The waits on a read's own rows, each until they carry what a write changed. */
export interface CarriedWaits<Row> {
  /** Settles every wait the rows the read answered now satisfy; the read calls it after each answer. */
  readonly answered: Effect.Effect<void>;
  /**
   * Waits until the rows the read answered satisfy `until`, at once where
   * they do already: how a write whose service hands no transaction stands
   * until the read carries it (`@repo/sync`'s `Written.carried`). It settles
   * too once the scope closes, so a read that ends holds no write, and gives
   * up after `TX_WAIT_TIMEOUT`, said in the log, since the write committed.
   * Note that it reads the rows the read answered, never what the read
   * shows, since a write's draw stands over them meanwhile.
   */
  readonly carried: (until: (rows: readonly Row[]) => boolean) => Effect.Effect<void>;
}

/** The waits on the rows `answered` reads, each as the read last answered them, for as long as the scope stands. */
export function carriedWaits<Row>(
  answered: () => readonly Row[],
): Effect.Effect<CarriedWaits<Row>, never, Scope.Scope> {
  return Effect.gen(function* () {
    /** Each wait standing, by what it waits for. */
    const waits = new Map<Deferred.Deferred<void>, (rows: readonly Row[]) => boolean>();
    let open = true;

    /** Settles every wait the rows now satisfy, or every one where `all` says the scope closed. */
    const settle = (all: boolean) => {
      const rows = answered();

      for (const [settled, until] of waits) {
        if (!all && !until(rows)) continue;
        waits.delete(settled);
        Deferred.doneUnsafe(settled, Effect.void);
      }
    };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        open = false;
        settle(true);
      }),
    );

    const carried = (until: (rows: readonly Row[]) => boolean) =>
      Effect.suspend(() => {
        if (!open || until(answered())) return Effect.void;
        const settled = Deferred.makeUnsafe<void>();
        waits.set(settled, until);

        return Deferred.await(settled).pipe(
          Effect.timeoutOption(TX_WAIT_TIMEOUT),
          Effect.flatMap((arrived) =>
            Option.isSome(arrived)
              ? Effect.void
              : Effect.logWarning("live-collection: a write's rows did not arrive on its read"),
          ),
          Effect.ensuring(Effect.sync(() => waits.delete(settled))),
        );
      });

    return { answered: Effect.sync(() => settle(false)), carried };
  });
}

/**
 * What a write's service call answered: the caller's own answer, the
 * transaction it committed in, and the row's fields as the service then
 * holds them, or that it is gone, taken in the read's place where it hands
 * no wait; where the answer says none of them, the fields the write drew
 * are taken instead.
 */
interface RowWritten<Row, Answer> {
  readonly answer: Answer;
  readonly txid: string | undefined;
  readonly fields?: Partial<Row> | typeof ROW_GONE;
}

/** A write the service refused, which takes back what it drew, and what the caller answers for it. */
interface RowRefused<Answer> {
  readonly refused: Answer;
}

/**
 * A write to one row: what the row's fields become, from the row as it is
 * drawn now, or that it is gone, and the service call that writes it,
 * answering what the caller answers either way.
 */
export type RowWrite<Row> = <Answer>(
  key: string,
  change: (row: Row) => Partial<Row> | typeof ROW_GONE,
  written: Effect.Effect<RowWritten<Row, Answer> | RowRefused<Answer>>,
) => Effect.Effect<Answer>;

/**
 * A write to one row of `kind`, declared for the one call and written on
 * `pool`: drawn at once over every read that holds the row, standing until
 * those reads carry it, and taken back where the service refused it. It
 * serves the row writes still served by hand (`gateway-door.ts`), and a
 * write the service already answered, held over its row until the reads
 * carry it.
 */
export function rowWriteOn<Row extends object>(
  pool: EntityPool,
  kind: RowKind<Row, FieldChange<Row>>,
): RowWrite<Row> {
  return (key, change, written) =>
    pool.write(
      {
        kind,
        keys: () => [key],
        change: () => change,
        send: () =>
          Effect.map(written, (result) => {
            if ("refused" in result) return result;
            const { answer, txid, fields } = result;

            return {
              answer,
              txid,
              ...(fields === undefined ? undefined : { taken: () => fields }),
            };
          }),
      },
      undefined,
    );
}

/** One account read, for the account it is opened for, until its fiber is let go. */
type AccountRead = (userId: string) => Effect.Effect<void>;

/**
 * The reads that stand for the signed-in session, as the Inbox's feed does:
 * each opened once for the account signed in, by its name, and every one
 * closed together when the session ends, so no read handles a sign-out or
 * an account switch itself.
 */
export interface AccountReads<Name extends string> {
  /** Opens `name`'s read for the account signed in unless it stands for it already, closing the last account's reads first; nothing while nobody is signed in. */
  readonly open: (name: Name, read: AccountRead) => Effect.Effect<void>;
  /** Opens `name`'s read again at once, as Try again asks, rather than waiting on its own restart. */
  readonly reopen: (name: Name, read: AccountRead) => Effect.Effect<void>;
  /** Closes every read: the session ended, by a sign-out or another account signing in. */
  readonly end: Effect.Effect<void>;
}

/**
 * The account lifetime for the account `accountId` names now, its reads
 * closed with the caller's scope; `ended` runs once a session's reads are
 * closed, so what they drew is let go before the next account's draw.
 */
export function accountReads<Name extends string>(
  accountId: () => string | undefined,
  ended: Effect.Effect<void>,
): Effect.Effect<AccountReads<Name>, never, Scope.Scope> {
  return Effect.map(FiberMap.make<Name>(), (reads) => {
    /** The account every standing read is for; none while none stands. */
    let session: string | undefined;

    const end = Effect.suspend(() => {
      if (session === undefined) return Effect.void;
      session = undefined;

      return Effect.andThen(FiberMap.clear(reads), ended);
    });

    const run = (name: Name, read: AccountRead, onlyIfMissing: boolean) =>
      Effect.gen(function* () {
        const userId = accountId();

        // Note that another account's reads are closed before this one's opens, so nothing it drew reaches the next.
        if (userId !== session) yield* end;

        if (userId === undefined) return;
        session = userId;
        yield* FiberMap.run(reads, name, read(userId), { onlyIfMissing });
      });

    return {
      open: (name, read) => run(name, read, true),
      reopen: (name, read) => run(name, read, false),
      end,
    };
  });
}

/** How many reads no window holds any longer stay open, the latest let go kept, so a window stepping back to one draws it from where it stands rather than from cold. */
const RECENT_READS = 8;

/** How a held lifetime keeps the reads no window holds any longer. */
interface LetGo<Key> {
  /** Whether a read let go stops following, what it told standing until it is closed, so one nobody looks at moves nothing; it follows anew once held again. */
  readonly pause: boolean;
  /** Which of the reads let go lately stay, from those let go, the latest last, in that order. */
  readonly kept: (recent: readonly Key[]) => readonly Key[];
}

/**
 * The reads the windows hold, as a plan's inbox is: each
 * opened by the first window's hold and kept while any holds it; once the
 * last lets go it stays among those let go lately that `LetGo` keeps, open
 * or paused, until later ones push it out, or the session ends.
 */
interface HeldReads<Key> {
  /** Holds `key`'s read for the caller's scope, opening it unless it stands. */
  readonly hold: (key: Key) => Effect.Effect<void, never, Scope.Scope>;
  /** Whether any window holds `key` now, rather than having let it go lately or never held it. */
  readonly held: (key: Key) => boolean;
  /** Every key a window holds now. */
  readonly holding: () => readonly Key[];
  /** Opens `key`'s read again at once, as Try again asks, where a window holds it, or let it go lately and it stands open; nothing otherwise. */
  readonly reopen: (key: Key) => Effect.Effect<void>;
  /** Opens every read a window holds again, as the account signing in asks, so a hold taken while nobody was signed in reads now. */
  readonly reopenHeld: Effect.Effect<void>;
  /** Closes every read let go lately that `which` names; one a window holds stands. */
  readonly drop: (which: (key: Key) => boolean) => Effect.Effect<void>;
  /** Closes every read, those let go lately among them: the session ended. The windows' holds stand, for `reopenHeld`. */
  readonly end: Effect.Effect<void>;
}

/**
 * The held lifetime over `read`, each key's read run as its own fiber until
 * it is closed, or paused where `letGo` says; `closed` runs as one key's
 * read is closed for good, and `ended` once every read is, so what each
 * told is let go.
 */
function heldReads<Key>(
  read: (key: Key) => Effect.Effect<void>,
  closed: (key: Key) => Effect.Effect<void>,
  ended: Effect.Effect<void>,
  /** How the reads let go lately are kept; the latest `RECENT_READS`, open, where none is said. */
  letGo: LetGo<Key> = { pause: false, kept: (recent) => recent.slice(-RECENT_READS) },
): Effect.Effect<HeldReads<Key>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const fibers = yield* FiberMap.make<Key>();
    /** How many windows hold each read. */
    const holders = MutableHashMap.empty<Key, number>();
    /** The reads let go by every window, the latest last. */
    let recent: Key[] = [];
    const holdersOf = (key: Key) => Option.getOrElse(MutableHashMap.get(holders, key), () => 0);
    const notRecent = (key: Key) => recent.filter((other) => !Equal.equals(other, key));
    const close = (key: Key) => Effect.andThen(FiberMap.remove(fibers, key), closed(key));

    const release = (key: Key) =>
      Effect.gen(function* () {
        const left = holdersOf(key) - 1;

        if (left > 0) {
          MutableHashMap.set(holders, key, left);

          return;
        }

        MutableHashMap.remove(holders, key);
        recent = [...notRecent(key), key];

        if (letGo.pause) yield* FiberMap.remove(fibers, key);
        // Note that a read let go is closed only once later ones push it out, so a window stepping back a few draws from where it stands.
        const kept = letGo.kept(recent);

        for (const gone of recent) {
          if (!kept.some((other) => Equal.equals(other, gone))) yield* close(gone);
        }

        recent = [...kept];
      });

    return {
      hold: (key) =>
        Effect.gen(function* () {
          MutableHashMap.set(holders, key, holdersOf(key) + 1);
          recent = notRecent(key);
          yield* FiberMap.run(fibers, key, read(key), { onlyIfMissing: true });
          yield* Effect.addFinalizer(() => release(key));
        }),
      held: (key) => holdersOf(key) > 0,
      holding: () => [...MutableHashMap.keys(holders)],
      reopen: (key) =>
        Effect.suspend(() =>
          holdersOf(key) > 0 || (!letGo.pause && recent.some((other) => Equal.equals(other, key)))
            ? FiberMap.run(fibers, key, read(key))
            : Effect.void,
        ),
      reopenHeld: Effect.suspend(() =>
        Effect.forEach(
          [...MutableHashMap.keys(holders)],
          (key) => FiberMap.run(fibers, key, read(key)),
          { discard: true },
        ),
      ),
      drop: (which) =>
        Effect.suspend(() => {
          const gone = recent.filter(which);
          recent = recent.filter((key) => !which(key));

          return Effect.forEach(gone, close, { discard: true });
        }),
      end: Effect.suspend(() => {
        recent = [];

        return Effect.andThen(FiberMap.clear(fibers), ended);
      }),
    };
  });
}

/** A held read whose keys stand in its slice itself, as every read on `heldSlice` does; the feed's stand under its rows. */
export type SliceKeyed = {
  [Slice in HostReadSlice &
    LiveRead]: (typeof HOST_READ_SLICE)[Slice]["on"] extends typeof KEYS_ON.SLICE ? Slice : never;
}[HostReadSlice & LiveRead];

/** What a held read's follow tells of its key as its read moves. */
export interface HeldAnswers<Rows> {
  /** The rows its read answered, which stand as where it is until the next answer; `confirmed`, where the read draws writes over them, the same rows as the service alone answered them, which is what a kept read keeps. */
  readonly answered: (rows: Rows, confirmed?: () => Rows) => void;
  /** That its read did not answer, with what failed beneath it where the read said: failed where it never has, left as it stands where it already failed the same way (`sameFailureFacts`), and kept as it stood otherwise, since its next answer brings it up to date. */
  readonly unanswered: (cause?: FailureFacts) => void;
  /** That its read is asked again, as Try again asks: unread meanwhile where it had failed, so it draws as loading. */
  readonly retried: () => void;
  /** The rows its read holds now, as its last answer left them; none before it first answers. */
  readonly rows: () => Rows | undefined;
  /** Rows laid from what stands rather than from the service, such as a send drawn on them or a page that could not be read beside them, which stand as the kept answer while that is what they were laid over. */
  readonly redrawn: (rows: Rows) => void;
  /** That its read was refused for good, a thing deleted or no longer reached: what it held is let go, the device's kept copy among it, at once, and it stands failed, with what failed beneath it where the read said. */
  readonly refused: (cause?: FailureFacts) => void;
  /** Whether what it holds is the answer the device kept from an earlier session, which no answer of the service's has replaced yet. */
  readonly kept: () => boolean;
}

/** The keys the windows hold of one held read, and what the host does for them. */
export interface HeldSlice<Key> {
  /** Holds `key`'s read for the caller's scope, following it unless it stands. */
  readonly hold: HeldReads<Key>["hold"];
  readonly held: HeldReads<Key>["held"];
  /** Reads `key` again at once, as Try again asks, telling it unread meanwhile where it had failed. */
  readonly retry: (key: Key) => Effect.Effect<void>;
  /** Follows every held key anew, as the account gate opening asks. */
  readonly open: Effect.Effect<void>;
  /** Closes every key let go lately that `which` names, dropping what it holds, as an agent archived asks; one a window holds stands. */
  readonly drop: HeldReads<Key>["drop"];
  /** Lets every follow go and tells no key held: the session ended. */
  readonly end: Effect.Effect<void>;
}

/**
 * What the keys let go lately may come to, measured as each is let go: how
 * many, how many bytes of JSON in all, and how many one may come to, one
 * past that closed at once rather than crowd the rest out. A key a window
 * holds counts against none of it, and is never closed.
 */
export interface HeldBudget {
  readonly reads: number;
  readonly bytes: number;
  readonly bytesEach: number;
}

/** A held slice's rows by key, read and laid apart from its follows, as a write's answer lays a key's. */
export interface HeldRows<Key, Rows> {
  /** The rows `key` holds on the slice now; none where its read has not answered, or nobody holds it. */
  readonly rowsOf: (key: Key) => Rows | undefined;
  /**
   * Lays `rows` at `key` as an answer of its read would be, as a write's
   * answer is drawn before its read carries it. Note that a key nobody holds
   * stands laid until one holds it and lets it go, or the session ends.
   */
  readonly lay: (key: Key, rows: Rows) => void;
  /**
   * Lays `step` over `key`'s rows as a page its read answered apart from its
   * follow, such as an older page a window asked for: over the rows drawn and
   * over those the service answered alike, so what the read keeps holds it
   * too; false, and nothing laid, where `step` answers none for the rows drawn.
   */
  readonly paged: (key: Key, step: (rows: Rows | undefined) => Rows | undefined) => boolean;
  /** Lets go of what the device kept of `key`'s read, and of the rows it holds in memory, as a thing deleted asks, keeping nothing more of it for the session. */
  readonly forget: (key: Key) => Effect.Effect<void>;
  /** Lets go of the service's last answer at `key`, as a refusal heard elsewhere asks once it let go of its kept copy, so nothing is kept of it until the service answers again; what it draws stands. */
  readonly unserve: (key: Key) => void;
}

/** `keyed` with `read` laid at `path`, or the key there dropped where it is none, every other key and level the very one held. */
function withKeyLaid<Read extends object>(
  keyed: SliceLevel,
  path: readonly string[],
  read: Read | undefined,
) {
  const [id, ...below] = path;

  if (id === undefined) return keyed;

  if (below.length > 0) {
    const level = Object.hasOwn(keyed, id) ? keyed[id] : undefined;

    const laid: SliceLevel = withKeyLaid(isSliceLevel(level) ? level : {}, below, read);

    return { ...keyed, [id]: laid };
  }

  // Note that a key dropped leaves every other key where it stood, as deleting it from a copy would.
  return read === undefined
    ? Object.fromEntries(Object.entries(keyed).filter(([key]) => key !== id))
    : { ...keyed, [id]: read };
}

/** A level of a held slice: its keys by id, each holding a level below or a key's read, as Effect's record reads it. */
type SliceLevel = ReadonlyRecord<string, unknown>;

/** Whether `value` is a level whose keys can be read by id, rather than a primitive or nothing. */
function isSliceLevel(value: unknown): value is SliceLevel {
  return Predicate.isObjectOrArray(value);
}

/** The read `keyed` holds at `path`; none where it holds none. */
function readAt<Level extends object>(
  keyed: Level,
  path: readonly string[],
): AppHostRead<unknown> | undefined {
  let level: unknown = keyed;

  for (const id of path) {
    level = isSliceLevel(level) && Object.hasOwn(level, id) ? level[id] : undefined;
  }

  // SAFETY: what a held slice holds at a key's whole path is that key's read (`HostReadKeyPath`).
  return level as AppHostRead<unknown> | undefined;
}

const encoder = new TextEncoder();

/** How often at most a held read's answers are kept, the latest as each stretch ends, so a read answering as fast as a chat writes is written a few times a minute rather than on each answer. */
const KEEP_EVERY = Duration.seconds(10);

/**
 * The held lifetime over one read the windows hold by key (`heldReads`),
 * told whole on its slice as each key's read moves: laid at the key's path
 * as its follow last answered it, kept where a later read does not answer,
 * and failed where it never answered; one let go for good is dropped, and
 * every one once the session ends. A key let go stays among the latest
 * `RECENT_READS`, open, or, where the read says so, paused, its rows
 * standing, among those its budget keeps. Behind a closed gate a held key
 * is followed only once the gate opens (`open`). A read kept across a
 * launch (`kept`) lays a key's kept answer, marked kept, where a window
 * holds it and nothing stands, before its follow first answers, and keeps
 * the service's answers at most once every ten seconds, the latest as each
 * stretch ends, and again as a
 * window lets it go, apart from the answer's own fiber. One whose kept copy
 * is drawn behind an experiment (`HeldKept.behindExperiment`) lays it again
 * on every key a window holds where nothing stands as the experiment turns
 * on (`HeldKept.turnedOn`), since a hold taken before the account's
 * workspaces stood read it as off and drew nothing kept. Note that the
 * slice is told as a statement, the moment it moves, so a follow that
 * answers from a callback tells it as one that answers from a fiber does.
 */
export function heldSlice<Slice extends SliceKeyed, Key>(options: {
  /** The slice with no key held, as the host stands before any window holds one and after the session ends. */
  readonly empty: AppState[Slice];
  readonly path: (key: Key) => HostReadKeyPath<Slice>;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /** `key`'s read followed until let go, each answer and each failure to answer told through `answers`; one held again after a pause follows on from the rows it left. */
  readonly follow: (key: Key, answers: HeldAnswers<AppHostReads[Slice]>) => Effect.Effect<void>;
  readonly tell: (slice: AppState[Slice]) => void;
  /** Whether a key let go stops following, its rows standing until it is closed, so one nobody looks at moves nothing; none keeps it open. */
  readonly pause?: boolean;
  /** What the keys let go lately may come to; none keeps the latest `RECENT_READS`. */
  readonly budget?: HeldBudget;
  /** What the read keeps of its answers across a launch (`held-kept.ts`), or that it keeps nothing past the session, and why. */
  readonly kept: HeldKeeping<Key, AppHostReads[Slice]>;
  /** Whether rows its follow answered say it was refused for good, a thing deleted or no longer reached, which let go of the device's kept copy at once rather than being kept; none says none are. */
  readonly denied?: ((rows: AppHostReads[Slice]) => boolean) | undefined;
  /** Whether a kept copy whose read failed says so beside its rows, as a read a window's callback reads once (`readHeld`) must, so it fails rather than waiting for good; none leaves the kept copy standing as it is. */
  readonly keptFails?: boolean | undefined;
}): Effect.Effect<HeldSlice<Key> & HeldRows<Key, AppHostReads[Slice]>, never, Scope.Scope> {
  return Effect.gen(function* () {
    let held = options.empty;
    const keptAnswers = keptOf(options.kept);
    /** The keys whose answer is to be kept, or whose kept copy let go, written by a fiber of their own so no answer waits on the disk. */
    const keeping = yield* Queue.unbounded<{ readonly key: Key; readonly forget: boolean }>();
    /** Each key's keep waiting out its stretch (`KEEP_EVERY`), which keeps the answer standing as it ends. */
    const settling = yield* FiberMap.make<Key>();
    /** The keys whose kept copy was let go for good, as a thing deleted asks, which keep nothing more for the session, since what was deleted never answers again. */
    const forgotten = MutableHashMap.empty<Key, true>();
    /** How many bytes of JSON each key let go came to as it was let go. */
    const sizes = MutableHashMap.empty<Key, number>();
    /** Each key's rows as the service last answered them (`answered`), what a keep writes, never rows laid over them from what stands (`lay`, `redrawn`), such as a write drawn before the service takes it. */
    const served = MutableHashMap.empty<Key, AppHostReads[Slice]>();
    /** The keys whose read the service last refused for good, until it answers again, on which no kept copy is laid as the experiment turns on, since their copy is let go. */
    const refusedNow = MutableHashMap.empty<Key, true>();

    const lay = (key: Key, read: AppHostRead<AppHostReads[Slice]> | undefined) => {
      // SAFETY: a read laid at a key's path keeps the slice's own shape, which that path is declared by.
      held = withKeyLaid(held, options.path(key), read) as AppState[Slice];
      options.tell(held);
    };

    const readOf = (key: Key) => readAt(held, options.path(key));

    // Note that only an answer the service gave is kept, as it gave it (`served`), never a write drawn over it that the service may yet refuse, such as a reminder set as the network drops; nor a kept one laid back that no answer has replaced yet, nor one its `denied` names, whose kept copy was let go, nor a key forgotten, so a window letting it go never writes it back.
    const keepNow = (key: Key) =>
      Effect.suspend(() => {
        const rows = Option.getOrUndefined(MutableHashMap.get(served, key));

        if (
          keptAnswers === undefined ||
          rows === undefined ||
          readOf(key)?.kept === true ||
          MutableHashMap.has(forgotten, key)
        ) {
          return Effect.void;
        }

        return options.denied?.(rows) === true ? Effect.void : keptAnswers.keep(key, rows);
      });

    // Note that an answer starts a stretch of `KEEP_EVERY` where none runs, and the answer standing as it ends is kept, later answers riding along rather than putting it off, so a read held for a whole session keeps what it last answered and one that never rests still writes.
    // Note that a copy let go goes at once, its keep waiting to settle let go with it, so a refusal is never followed by the answer it replaced.
    const forgetNow = (key: Key) =>
      keptAnswers === undefined
        ? Effect.void
        : Effect.andThen(FiberMap.remove(settling, key), keptAnswers.forget(key));

    if (keptAnswers !== undefined) {
      yield* Effect.forkScoped(
        Effect.forever(
          Effect.flatMap(Queue.take(keeping), ({ key, forget }) => {
            if (forget) return forgetNow(key);

            return keptAnswers.shared === true
              ? keepNow(key)
              : FiberMap.run(settling, key, Effect.delay(keepNow(key), KEEP_EVERY), {
                  onlyIfMissing: true,
                });
          }),
        ),
      );
    }

    const answers = (key: Key): HeldAnswers<AppHostReads[Slice]> => ({
      answered: (rows, confirmedRows) => {
        MutableHashMap.remove(refusedNow, key);
        // Note that a read that draws writes over what it tells keeps the service's rows alone (`confirmedRows`), since a launch that ends before the service answers a write still out would draw it next time as the account's.
        MutableHashMap.set(
          served,
          key,
          keptAnswers !== undefined && confirmedRows !== undefined ? confirmedRows() : rows,
        );
        lay(key, { rows });

        if (keptAnswers !== undefined) {
          Queue.offerUnsafe(keeping, { key, forget: options.denied?.(rows) === true });
        }
      },
      redrawn: (rows) => lay(key, readOf(key)?.kept === true ? { rows, kept: true } : { rows }),
      // Note that a refusal lets go of the service's last answer too, so no keep after it, the window's let-go among them, writes back what was deleted.
      refused: (cause) => {
        MutableHashMap.remove(served, key);
        MutableHashMap.set(refusedNow, key, true);
        lay(key, cause === undefined ? { failed: true } : { failed: true, cause });

        if (keptAnswers !== undefined) Queue.offerUnsafe(keeping, { key, forget: true });
      },
      kept: () => readOf(key)?.kept === true,
      // Note that a read that stops answering keeps its rows, since its next answer brings them up to date.
      unanswered: (cause) => {
        const read = readOf(key);
        // Note that a read failed again as it already stands failed is left as it is, because each attempt's facts name a trace of their own, so laying them moved the slice, and every window, on each restart of a read that keeps failing.
        const repeated = read?.failed === true && sameFailureFacts(read.cause, cause);

        if (read?.rows === undefined && !repeated) {
          lay(key, cause === undefined ? { failed: true } : { failed: true, cause });
        }

        // Note that a copy kept from an earlier launch whose first read failed says so beside its rows, which a window still draws, so a callback waiting for the service's answer (`readHeld`) takes the kept copy rather than waiting for good.
        // SAFETY: what a key's path holds is that key's read (`HostReadKeyPath`), whose rows are its slice's.
        const rows = read?.rows as AppHostReads[Slice] | undefined;

        if (
          options.keptFails === true &&
          rows !== undefined &&
          read?.kept === true &&
          read.failed !== true
        ) {
          lay(
            key,
            cause === undefined
              ? { rows, kept: true, failed: true }
              : { rows, kept: true, failed: true, cause },
          );
        }
      },
      retried: () => {
        const read = readOf(key);

        if (read?.failed !== true) return;
        // SAFETY: what a key's path holds is that key's read (`HostReadKeyPath`), whose rows are its slice's.
        const rows = read.rows as AppHostReads[Slice] | undefined;

        // Note that a kept copy whose read failed stands kept as it is asked again, rather than drawn unread.
        if (rows === undefined) lay(key, UNREAD);
        else lay(key, { rows, kept: true });
      },
      // SAFETY: what a key's path holds is that key's read (`HostReadKeyPath`), whose rows are its slice's.
      rows: () => readOf(key)?.rows as AppHostReads[Slice] | undefined,
    });

    const sizeOf = (key: Key) =>
      Option.getOrElse(MutableHashMap.get(sizes, key), () => {
        const size = encoder.encode(JSON.stringify(readOf(key) ?? null)).byteLength;
        MutableHashMap.set(sizes, key, size);

        return size;
      });

    const budget = options.budget;

    /** The keys let go lately the budget keeps, the latest first in: each past `bytesEach` closed, and every one from the first past the count or the bytes on. */
    const kept = (recent: readonly Key[]): readonly Key[] => {
      if (budget === undefined) return recent.slice(-RECENT_READS);
      const keeping: Key[] = [];
      let bytes = 0;

      for (const key of recent.toReversed()) {
        const size = sizeOf(key);

        if (size > budget.bytesEach) continue;

        if (keeping.length >= budget.reads || bytes + size > budget.bytes) break;
        keeping.push(key);
        bytes += size;
      }

      return keeping.toReversed();
    };

    /** Lays `key`'s kept answer, marked kept, where nothing stands at it and `standing` still holds once the store answers, saying a failure beside it where `afterFailure` asks; nothing where none was kept. */
    const layKept = (key: Key, standing: () => boolean, afterFailure: boolean) =>
      Effect.gen(function* () {
        if (keptAnswers === undefined || readOf(key)?.rows !== undefined) return;
        const rows = yield* keptAnswers.loaded(key);

        // Note that a key forgotten while its kept copy was read, a delete landing as the store answers, draws nothing of it.
        if (
          rows !== undefined &&
          readOf(key)?.rows === undefined &&
          !MutableHashMap.has(forgotten, key) &&
          standing()
        ) {
          const failed = readOf(key);

          // Note that a copy laid over a read that already failed says so beside its rows where the read asks it to (`keptFails`), as one whose first read fails does.
          lay(
            key,
            afterFailure && options.keptFails === true && failed?.failed === true
              ? failed.cause === undefined
                ? { rows, kept: true, failed: true }
                : { rows, kept: true, failed: true, cause: failed.cause }
              : { rows, kept: true },
          );
        }
      });

    const reads = yield* heldReads<Key>(
      (key) =>
        Effect.suspend(() => (options.gate() ? options.follow(key, answers(key)) : Effect.void)),
      (key) =>
        Effect.sync(() => {
          MutableHashMap.remove(sizes, key);
          MutableHashMap.remove(served, key);
          MutableHashMap.remove(refusedNow, key);
          lay(key, undefined);
        }),
      Effect.sync(() => {
        MutableHashMap.clear(sizes);
        MutableHashMap.clear(served);
        MutableHashMap.clear(refusedNow);
        held = options.empty;
        options.tell(held);
      }),
      { pause: options.pause === true, kept },
    );

    // Note that a key held as the experiment turns on lays its own kept copy, and that a key let go while its copy was read draws nothing of it.
    if (keptAnswers?.behindExperiment === true && keptAnswers.turnedOn !== undefined) {
      const turnedOn = yield* keptAnswers.turnedOn;

      yield* Effect.forkScoped(
        Stream.runForEach(turnedOn, () =>
          Effect.forEach(
            reads.holding(),
            (key) => {
              // Note that a copy is laid where no rows stand once the store answers and the service has not refused the read for good, so an answer or a refusal landing meanwhile is never drawn over, while a failure to answer stands beside it (`layKept`).
              const standing = () => reads.held(key) && !MutableHashMap.has(refusedNow, key);

              return standing() ? layKept(key, standing, true) : Effect.void;
            },
            { discard: true },
          ),
        ),
      );
    }

    return {
      // Note that a key held again moves once more, so it is measured anew as it is next let go.
      // Note that a kept answer is laid only where nothing stands, so rows a window still draws are never drawn over, and it is laid before the hold starts the follow, which reads on from it.
      hold: (key) =>
        Effect.gen(function* () {
          MutableHashMap.remove(sizes, key);

          if (keptAnswers === undefined) return yield* reads.hold(key);
          yield* layKept(key, () => true, false);
          yield* reads.hold(key);
          // Note that the answer is kept before the hold's own release, which a read that is not paused may close, except to a shared store, which kept each answer as it came.
          yield* Effect.addFinalizer(() =>
            Effect.andThen(
              FiberMap.remove(settling, key),
              keptAnswers.shared === true ? Effect.void : keepNow(key),
            ),
          );
        }),
      held: reads.held,
      retry: (key) => Effect.andThen(Effect.sync(answers(key).retried), reads.reopen(key)),
      rowsOf: (key) => answers(key).rows(),
      // Note that rows laid apart from a follow move what a key let go comes to, so it is measured anew, and that rows laid over a kept answer, such as a send drawn on it, are still the kept answer until the service's replaces it.
      lay: (key, rows) => {
        MutableHashMap.remove(sizes, key);
        lay(key, readOf(key)?.kept === true ? { rows, kept: true } : { rows });
      },
      // Note that the service's own rows take the page only where they still stand, and are kept as an answer is, at most once a stretch, while a kept copy laid back is never written over.
      paged: (key, step) => {
        const rows = step(answers(key).rows());

        if (rows === undefined) return false;
        const was = Option.getOrUndefined(MutableHashMap.get(served, key));
        const answered = was === undefined ? undefined : step(was);

        if (answered !== undefined) MutableHashMap.set(served, key, answered);
        MutableHashMap.remove(sizes, key);
        lay(key, readOf(key)?.kept === true ? { rows, kept: true } : { rows });

        if (keptAnswers !== undefined && answered !== undefined) {
          Queue.offerUnsafe(keeping, { key, forget: false });
        }

        return true;
      },
      // Note that a key forgotten keeps nothing more, its let-go keep and any page still on its way among it, and draws nothing of what it held, so neither a page closing after the delete nor a link opening it again before any answer says it is gone draws or writes back what was deleted.
      forget: (key) =>
        Effect.andThen(
          Effect.andThen(
            Effect.sync(() => {
              MutableHashMap.set(forgotten, key, true);
              MutableHashMap.remove(sizes, key);
              MutableHashMap.remove(served, key);
              lay(key, undefined);
            }),
            forgetNow(key),
          ),
          reads.drop((other) => Equal.equals(other, key)),
        ),
      unserve: (key) => void MutableHashMap.remove(served, key),
      open: reads.reopenHeld,
      drop: reads.drop,
      end: reads.end,
    };
  });
}
