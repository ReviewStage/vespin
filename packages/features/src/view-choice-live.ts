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

export type ViewChoiceLiveRow = LiveRowOf<typeof VIEW_CHOICES_READ.parts.choices>;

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

type KeptOver = { readonly read: false } | { readonly read: true; readonly value: unknown };

export interface PendingViewChoice {
  readonly write: ViewChoiceWrite;
  readonly keptOver?: KeptOver | undefined;
}

export type PendingViewChoices = ReadonlyMap<
  ViewChoiceKey,
  ReadonlyMap<string | null, PendingViewChoice>
>;

interface ViewChoiceSent {
  readonly pending: PendingViewChoices;
  readonly sent: PendingViewChoice;
}

const NO_PENDING_VIEW_CHOICES: PendingViewChoices = new Map();

export function pendingViewChoice(
  pending: PendingViewChoices,
  key: ViewChoiceKey,
  workspaceId: string | null,
): PendingViewChoice | undefined {
  return pending.get(key)?.get(workspaceId);
}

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

function placed(
  rows: readonly ViewChoiceLiveRow[],
  write: ViewChoiceWrite,
): ViewChoiceLiveRow | undefined {
  return rows.find((each) => each.key === write.key && each.workspaceId === write.workspaceId);
}

function carries(rows: readonly ViewChoiceLiveRow[], write: ViewChoiceWrite): boolean {
  const row = placed(rows, write);

  return row === undefined ? write.value === null : Equal.equals(row.value, write.value);
}

function keptOver(
  rows: readonly ViewChoiceLiveRow[] | undefined,
  write: ViewChoiceWrite,
): KeptOver {
  return rows === undefined ? { read: false } : { read: true, value: placed(rows, write)?.value };
}

function readOver(
  each: PendingViewChoice,
  rows: readonly ViewChoiceLiveRow[],
): PendingViewChoice | undefined {
  if (each.keptOver === undefined) return each;

  if (carries(rows, each.write)) return undefined;

  if (!each.keptOver.read) return { ...each, keptOver: keptOver(rows, each.write) };

  return Equal.equals(placed(rows, each.write)?.value, each.keptOver.value) ? each : undefined;
}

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

export interface ViewChoiceBook {
  readonly accountId: string | undefined;
  readonly pending: PendingViewChoices;
}

export const NO_VIEW_CHOICE_BOOK: ViewChoiceBook = {
  accountId: undefined,
  pending: NO_PENDING_VIEW_CHOICES,
};

export function viewChoiceBookOf(
  book: ViewChoiceBook,
  accountId: string | undefined,
): PendingViewChoices {
  return accountId !== undefined && book.accountId === accountId
    ? book.pending
    : NO_PENDING_VIEW_CHOICES;
}

export interface ViewChoiceChosen {
  readonly book: ViewChoiceBook;
  readonly sent: PendingViewChoice;
}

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

export function viewChoiceBookRead(
  book: ViewChoiceBook,
  accountId: string | undefined,
  live: readonly ViewChoiceLiveRow[] | undefined,
): ViewChoiceBook {
  if (accountId === undefined || book.accountId !== accountId) return book;
  const pending = viewChoicesRead(book.pending, live);

  return pending === book.pending ? book : { accountId, pending };
}

const MOVE_UP_STAND = { SENDING: "sending", ANSWERED: "answered" } as const;

type MoveUpStand = (typeof MOVE_UP_STAND)[keyof typeof MOVE_UP_STAND];

const MOVE_UP_SENT = new Map<string, Map<ViewChoiceKey, Map<string | null, MoveUpStand>>>();

export const VIEW_CHOICE_MOVE_UP = { WAIT: "wait", FORGET: "forget", SEND: "send" } as const;

export type ViewChoiceMoveUp = (typeof VIEW_CHOICE_MOVE_UP)[keyof typeof VIEW_CHOICE_MOVE_UP];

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

export function viewChoiceMoveUpAnswered(
  accountId: string | undefined,
  key: ViewChoiceKey,
  workspaceId: string | null | undefined,
): void {
  if (accountId === undefined || workspaceId === undefined) return;
  standMoveUp(accountId, key, workspaceId, MOVE_UP_STAND.ANSWERED);
}
