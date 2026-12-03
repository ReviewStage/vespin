/**
 * view-choice-live.ts -- the account's view choices as each of its devices follows them over the service's held poll: the read declared, and a choice as a reader reads it.
 *
 * The service answers one statement, every view choice the account keeps
 * (`view-choice-wire.ts`), each by its key and the workspace it is kept for,
 * none for one of a workspace the account has since left. Only the account
 * reads its own, never a teammate.
 */

import { Equal, Option, Schema } from "effect";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import {
  VIEW_CHOICE,
  type ViewChoiceKey,
  type ViewChoiceValue,
  type ViewChoiceWrite,
} from "./view-choice-wire.js";

/**
 * The account's view choices: one part, every choice it keeps. Note that
 * the key and the value are read as text and as any JSON, because a key a
 * later build declares, or a value it writes, is passed over by the reader
 * that does not know it rather than failing the rows beside it.
 */
export const VIEW_CHOICES_READ = liveRead({
  name: LIVE_READ.VIEW_CHOICES,
  path: HOSTED_SERVICE_PATH.LIVE_VIEW_CHOICES,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    choices: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        key: Schema.String,
        workspaceId: Schema.NullOr(Schema.String),
        value: Schema.Unknown,
      }),
      key: "id",
      order: [
        ["key", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
  },
});

export type ViewChoicesLiveAnswer = LiveReadAnswer<typeof VIEW_CHOICES_READ>;

/** One view choice as the statement delivers it. */
export type ViewChoiceLiveRow = LiveRowOf<typeof VIEW_CHOICES_READ.parts.choices>;

/**
 * The value the account keeps for `key`, in `workspaceId` for a
 * workspace's choice and in none for the account's own; none where it
 * keeps none, or keeps one this build cannot read, which then stands at
 * the surface's default.
 */
export function viewChoiceOf<Key extends ViewChoiceKey>(
  rows: readonly ViewChoiceLiveRow[],
  key: Key,
  workspaceId: string | null,
): Option.Option<ViewChoiceValue<Key>> {
  const row = rows.find((each) => each.key === key && each.workspaceId === workspaceId);

  if (row === undefined) return Option.none();
  const schema: Schema.Codec<ViewChoiceValue<Key>, unknown> = VIEW_CHOICE[key].schema;

  return Schema.decodeUnknownOption(schema)(row.value);
}

/**
 * The write of `key` in its place with `value` (null forgets it): under
 * the id of the row standing there, where the account keeps one, so the
 * service and the device's draw write over it, and under `made` where none
 * stands, the id the device mints for the row it draws before the service
 * answers.
 */
function viewChoiceWrite<Key extends ViewChoiceKey>(
  rows: readonly ViewChoiceLiveRow[],
  key: Key,
  workspaceId: string | null,
  value: ViewChoiceValue<Key> | null,
  made: string,
): ViewChoiceWrite {
  const standing = rows.find((row) => row.key === key && row.workspaceId === workspaceId);

  return { id: standing?.id ?? made, key, workspaceId, value };
}

/** What a kept choice's place held in the account's read as the service kept it: its row's value, none where no row stood, or unread where the read had not answered yet. */
type KeptOver = { readonly read: false } | { readonly read: true; readonly value: unknown };

/** A choice this device made that the account's read does not carry yet: the write sent for it, and, once the service kept it, what its place held then. */
export interface PendingViewChoice {
  readonly write: ViewChoiceWrite;
  readonly keptOver?: KeptOver | undefined;
}

/** The choices this device made that the service has not answered, by key, then by the workspace each is kept for (null for the account's own). */
export type PendingViewChoices = ReadonlyMap<
  ViewChoiceKey,
  ReadonlyMap<string | null, PendingViewChoice>
>;

/** The choices waiting once one more is sent, and the one sent. */
interface ViewChoiceSent {
  readonly pending: PendingViewChoices;
  readonly sent: PendingViewChoice;
}

/** No choice waiting on the service. */
const NO_PENDING_VIEW_CHOICES: PendingViewChoices = new Map();

/** The choice of `key` in `workspaceId` this device made and the service has not answered; none where none waits. */
export function pendingViewChoice(
  pending: PendingViewChoices,
  key: ViewChoiceKey,
  workspaceId: string | null,
): PendingViewChoice | undefined {
  return pending.get(key)?.get(workspaceId);
}

/**
 * `pending` once the choice of `key` in `workspaceId` is made with `value`
 * (null forgets it), and the write that makes it, through `viewChoiceWrite`.
 * Note that a place with no row read yet writes under the id its own earlier
 * choice minted, while that one still waits, so two quick choices write one
 * row rather than two.
 */
function viewChoiceSent<Key extends ViewChoiceKey>(
  pending: PendingViewChoices,
  rows: readonly ViewChoiceLiveRow[],
  key: Key,
  workspaceId: string | null,
  value: ViewChoiceValue<Key> | null,
  made: string,
): ViewChoiceSent {
  const earlier = pendingViewChoice(pending, key, workspaceId);
  const sent = { write: viewChoiceWrite(rows, key, workspaceId, value, earlier?.write.id ?? made) };
  const places = new Map(pending.get(key)).set(workspaceId, sent);

  return { pending: new Map(pending).set(key, places), sent };
}

/** The row `rows` hold in `write`'s place, none where none stands. */
function placed(
  rows: readonly ViewChoiceLiveRow[],
  write: ViewChoiceWrite,
): ViewChoiceLiveRow | undefined {
  return rows.find((each) => each.key === write.key && each.workspaceId === write.workspaceId);
}

/** Whether `rows` carry `write`: its place holding its value, or holding none where it forgets the choice. */
function carries(rows: readonly ViewChoiceLiveRow[], write: ViewChoiceWrite): boolean {
  const row = placed(rows, write);

  return row === undefined ? write.value === null : Equal.equals(row.value, write.value);
}

/** What `write`'s place holds in `rows`, or unread where the account's read has not answered. */
function keptOver(
  rows: readonly ViewChoiceLiveRow[] | undefined,
  write: ViewChoiceWrite,
): KeptOver {
  return rows === undefined ? { read: false } : { read: true, value: placed(rows, write)?.value };
}

/** `each` as the account's read `rows` leaves it: as it stands, with the read it is kept over where none was read, or none once the read carries it or its place moved. */
function readOver(
  each: PendingViewChoice,
  rows: readonly ViewChoiceLiveRow[],
): PendingViewChoice | undefined {
  if (each.keptOver === undefined) return each;

  if (carries(rows, each.write)) return undefined;

  if (!each.keptOver.read) return { ...each, keptOver: keptOver(rows, each.write) };

  return Equal.equals(placed(rows, each.write)?.value, each.keptOver.value) ? each : undefined;
}

/** `pending` once the service refused `settled`, or it never reached the service: let go where it is still its place's newest, and as it was where a newer choice was made since. */
function viewChoiceSettled(
  pending: PendingViewChoices,
  settled: PendingViewChoice,
): PendingViewChoices {
  const { key, workspaceId } = settled.write;
  const places = pending.get(key);

  if (places?.get(workspaceId) !== settled) return pending;
  const left = new Map(places);
  left.delete(workspaceId);
  const rest = new Map(pending);

  if (left.size === 0) rest.delete(key);
  else rest.set(key, left);

  return rest;
}

/**
 * `pending` once the account's read `rows` lands, none while it is unread:
 * a choice the service kept is let go once its place in the read carries
 * it, or holds anything other than it held when the service kept it, the
 * first read taken as that where none was read then. Note that a kept
 * choice is not let go at its answer, because the read reaches a reader
 * only on the host's next delivery, which can land after the answer, and a
 * draw between the two drew the choice before it (an iOS segment snapping
 * back, Dec 1, 2026); and that its place moved elsewhere lets it go too,
 * since a choice made on another device since then is the account's now.
 */
function viewChoicesRead(
  pending: PendingViewChoices,
  rows: readonly ViewChoiceLiveRow[] | undefined,
): PendingViewChoices {
  if (rows === undefined) return pending;
  const moved = { any: false };

  const read = new Map(
    [...pending].flatMap(([key, places]) => {
      const left = new Map(
        [...places].flatMap(([workspaceId, each]) => {
          const next = readOver(each, rows);

          if (next !== each) moved.any = true;

          return next === undefined ? [] : [[workspaceId, next] as const];
        }),
      );

      return left.size === 0 ? [] : [[key, left] as const];
    }),
  );

  return moved.any ? read : pending;
}

/** `pending` once the service kept `settled`, over the account's read `rows`, none while unread: standing until its place in the read carries it or moves (`viewChoicesRead`) where it is still its place's newest, and as it was where a newer choice was made since. */
function viewChoiceKept(
  pending: PendingViewChoices,
  settled: PendingViewChoice,
  rows: readonly ViewChoiceLiveRow[] | undefined,
): PendingViewChoices {
  const { key, workspaceId } = settled.write;
  const places = pending.get(key);

  if (places?.get(workspaceId) !== settled) return pending;
  const kept = { ...settled, keptOver: keptOver(rows, settled.write) };

  return viewChoicesRead(new Map(pending).set(key, new Map(places).set(workspaceId, kept)), rows);
}

/**
 * The choice of `key` as a reader draws it: the one this device made while
 * the account's read does not carry it (none where it forgets the choice), else
 * `stored`, the account's as read (`viewChoiceOf`). Note that a choice
 * made is drawn here at once, before the host's read carries it, since that
 * read reaches the screen only on the host's next delivery.
 */
export function viewChoiceDrawn<Key extends ViewChoiceKey>(
  stored: Option.Option<ViewChoiceValue<Key>>,
  pending: PendingViewChoice | undefined,
  key: Key,
): Option.Option<ViewChoiceValue<Key>> {
  if (pending === undefined) return stored;

  if (pending.write.value === null) return Option.none();
  const schema: Schema.Codec<ViewChoiceValue<Key>, unknown> = VIEW_CHOICE[key].schema;

  return Schema.decodeUnknownOption(schema)(pending.write.value);
}

/** The choices made on this device and not yet carried by the account's read, under the account that made them. */
export interface ViewChoiceBook {
  readonly accountId: string | undefined;
  readonly pending: PendingViewChoices;
}

/** A book holding no choice, for no account. */
export const NO_VIEW_CHOICE_BOOK: ViewChoiceBook = {
  accountId: undefined,
  pending: NO_PENDING_VIEW_CHOICES,
};

/**
 * The choices `accountId` made that its read does not carry yet; none for
 * any other account. Note that the book is the account's that made them, so
 * the next account signed in while one is still out never reads it.
 */
export function viewChoiceBookOf(
  book: ViewChoiceBook,
  accountId: string | undefined,
): PendingViewChoices {
  return accountId !== undefined && book.accountId === accountId
    ? book.pending
    : NO_PENDING_VIEW_CHOICES;
}

/** The book once a choice is chosen, and the choice sent. */
export interface ViewChoiceChosen {
  readonly book: ViewChoiceBook;
  readonly sent: PendingViewChoice;
}

/**
 * Whether choosing `chosen` (null forgets the choice) for `key` in
 * `workspaceId` writes, and what it writes: none where it equals the choice
 * drawn, the one `book` holds over `rows`. Note that a choice the same as
 * the one drawn changes nothing and is never written, since one drawn from
 * what the device kept, or a teammate's row offered only because it stands
 * chosen, would write back what another device has since changed; and that
 * the choice drawn is read from `book` as the press lands, so a second press
 * before the next draw is weighed against the first.
 */
export function viewChoiceChosen<Key extends ViewChoiceKey>(
  book: ViewChoiceBook,
  accountId: string,
  rows: readonly ViewChoiceLiveRow[],
  key: Key,
  workspaceId: string | null,
  chosen: ViewChoiceValue<Key> | null,
  made: string,
): ViewChoiceChosen | undefined {
  const standing = viewChoiceBookOf(book, accountId);

  const drawn = viewChoiceDrawn(
    viewChoiceOf(rows, key, workspaceId),
    pendingViewChoice(standing, key, workspaceId),
    key,
  );

  if (Equal.equals(chosen, Option.getOrNull(drawn))) return undefined;
  const { pending, sent } = viewChoiceSent(standing, rows, key, workspaceId, chosen, made);

  return { book: { accountId, pending }, sent };
}

/**
 * `book` once the service answered `sent`: kept where it `went`, over the
 * account's read as the client holds it (`answered`, none where only what
 * the device kept is held), and let go where it did not. Note that a choice
 * answered once another account is signed in leaves that account's book as
 * it stands, and that only the service's answer is read as carrying the
 * choice, never what the device kept.
 */
export function viewChoiceAnswered(
  book: ViewChoiceBook,
  accountId: string,
  sent: PendingViewChoice,
  went: boolean,
  answered: readonly ViewChoiceLiveRow[] | undefined,
): ViewChoiceBook {
  if (book.accountId !== accountId) return book;

  return {
    accountId,
    pending: went
      ? viewChoiceKept(book.pending, sent, answered)
      : viewChoiceSettled(book.pending, sent),
  };
}

/** `book` once every delivery of the account's read `live` (none while unread) lets go the choices whose place it carries or moved. */
export function viewChoiceBookRead(
  book: ViewChoiceBook,
  accountId: string | undefined,
  live: readonly ViewChoiceLiveRow[] | undefined,
): ViewChoiceBook {
  if (accountId === undefined || book.accountId !== accountId) return book;
  const pending = viewChoicesRead(book.pending, live);

  return pending === book.pending ? book : { accountId, pending };
}

/** Whether a place's move-up is still on its way or has been answered. */
const MOVE_UP_STAND = { SENDING: "sending", ANSWERED: "answered" } as const;

type MoveUpStand = (typeof MOVE_UP_STAND)[keyof typeof MOVE_UP_STAND];

/** The places a choice an earlier build kept has been sent up to the account this launch, by account, then key, then workspace (null for the account's own). */
const MOVE_UP_SENT = new Map<string, Map<ViewChoiceKey, Map<string | null, MoveUpStand>>>();

/** What a choice an earlier build kept does next: wait, be let go, or be sent up to the account. */
export const VIEW_CHOICE_MOVE_UP = { WAIT: "wait", FORGET: "forget", SEND: "send" } as const;

export type ViewChoiceMoveUp = (typeof VIEW_CHOICE_MOVE_UP)[keyof typeof VIEW_CHOICE_MOVE_UP];

/** Sets where the move-up of `key` in `workspaceId` under `accountId` stands. */
function standMoveUp(
  accountId: string,
  key: ViewChoiceKey,
  workspaceId: string | null,
  stand: MoveUpStand,
): void {
  const inAccount =
    MOVE_UP_SENT.get(accountId) ?? new Map<ViewChoiceKey, Map<string | null, MoveUpStand>>();

  const places = inAccount.get(key) ?? new Map<string | null, MoveUpStand>();

  MOVE_UP_SENT.set(accountId, inAccount.set(key, places.set(workspaceId, stand)));
}

/**
 * What a choice an earlier build kept on this device does next, `kept`
 * where one is left, once the account's read has `answered`: where the
 * account keeps none in its place (`unkept`), it is sent up, and let go only
 * once the account kept it, so a write that did not go is tried again next
 * launch rather than lost; where the account keeps one, the device's is let
 * go at once, since another device made it since. Note that a place is sent
 * once a launch, however many surfaces mount or remount, so a write refused
 * again and again never asks again while the app runs; that sending
 * claims the place, so ask only to act on the answer; and that while the
 * send is on its way the choice drawn is its own, so the device's copy waits
 * for `viewChoiceMoveUpAnswered`, after which a choice another device has
 * since made lets it go.
 */
export function viewChoiceMoveUp(
  accountId: string | undefined,
  key: ViewChoiceKey,
  workspaceId: string | null | undefined,
  state: { readonly answered: boolean; readonly kept: boolean; readonly unkept: boolean },
): ViewChoiceMoveUp {
  if (!state.answered || !state.kept) return VIEW_CHOICE_MOVE_UP.WAIT;

  if (accountId === undefined || workspaceId === undefined) return VIEW_CHOICE_MOVE_UP.WAIT;

  const stand = MOVE_UP_SENT.get(accountId)?.get(key)?.get(workspaceId);

  if (stand === MOVE_UP_STAND.SENDING) return VIEW_CHOICE_MOVE_UP.WAIT;

  if (!state.unkept) return VIEW_CHOICE_MOVE_UP.FORGET;

  if (stand === MOVE_UP_STAND.ANSWERED) return VIEW_CHOICE_MOVE_UP.WAIT;
  standMoveUp(accountId, key, workspaceId, MOVE_UP_STAND.SENDING);

  return VIEW_CHOICE_MOVE_UP.SEND;
}

/** Marks the move-up `viewChoiceMoveUp` sent for `key` in `workspaceId` as answered, whether the account kept it or not. */
export function viewChoiceMoveUpAnswered(
  accountId: string | undefined,
  key: ViewChoiceKey,
  workspaceId: string | null | undefined,
): void {
  if (accountId === undefined || workspaceId === undefined) return;
  standMoveUp(accountId, key, workspaceId, MOVE_UP_STAND.ANSWERED);
}
