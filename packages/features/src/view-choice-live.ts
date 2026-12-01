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
export function viewChoiceWrite<Key extends ViewChoiceKey>(
  rows: readonly ViewChoiceLiveRow[],
  key: Key,
  workspaceId: string | null,
  value: ViewChoiceValue<Key> | null,
  made: string,
): ViewChoiceWrite {
  const standing = rows.find((row) => row.key === key && row.workspaceId === workspaceId);

  return { id: standing?.id ?? made, key, workspaceId, value };
}

/** A choice this device made that the account's read does not carry yet: the write sent for it, and, once the service kept it, the account's rows as read then. */
export interface PendingViewChoice {
  readonly write: ViewChoiceWrite;
  readonly keptOver?: readonly ViewChoiceLiveRow[] | undefined;
}

/** The choices this device made that the service has not answered, by key, then by the workspace each is kept for (null for the account's own). */
export type PendingViewChoices = ReadonlyMap<
  ViewChoiceKey,
  ReadonlyMap<string | null, PendingViewChoice>
>;

/** The choices waiting once one more is sent, and the one sent. */
export interface ViewChoiceSent {
  readonly pending: PendingViewChoices;
  readonly sent: PendingViewChoice;
}

/** No choice waiting on the service. */
export const NO_PENDING_VIEW_CHOICES: PendingViewChoices = new Map();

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
export function viewChoiceSent<Key extends ViewChoiceKey>(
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

/** Whether `rows` carry `write`: its place holding its value, or holding none where it forgets the choice. */
function carries(rows: readonly ViewChoiceLiveRow[], write: ViewChoiceWrite): boolean {
  const row = rows.find((each) => each.key === write.key && each.workspaceId === write.workspaceId);

  return row === undefined ? write.value === null : Equal.equals(row.value, write.value);
}

/** `pending` once the service refused `settled`, or it never reached the service: let go where it is still its place's newest, and as it was where a newer choice was made since. */
export function viewChoiceSettled(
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
 * `pending` once a choice kept stands no longer: one the service kept is
 * let go once the account's read, `rows`, carries it, or holds anything
 * other than it held when the service kept it. Note that a kept choice is
 * not let go at its answer, because the read reaches a reader only on the
 * host's next delivery, which can land after the answer, and a draw between
 * the two drew the choice before it (an iOS segment snapping back, Dec 1,
 * 2026); and that a read moved elsewhere lets it go too, since a choice made
 * on another device since then is the account's now.
 */
export function viewChoicesRead(
  pending: PendingViewChoices,
  rows: readonly ViewChoiceLiveRow[],
): PendingViewChoices {
  const standing = (each: PendingViewChoice) =>
    each.keptOver === undefined ||
    (!carries(rows, each.write) && Equal.equals(rows, each.keptOver));

  const choices = [...pending.values()].flatMap((places) => [...places.values()]);

  if (choices.every(standing)) return pending;

  return new Map(
    [...pending].flatMap(([key, places]) => {
      const left = new Map([...places].filter(([, choice]) => standing(choice)));

      return left.size === 0 ? [] : [[key, left] as const];
    }),
  );
}

/** `pending` once the service kept `settled`, over the account's read `rows`: standing until the read carries it or moves (`viewChoicesRead`) where it is still its place's newest, and as it was where a newer choice was made since. */
export function viewChoiceKept(
  pending: PendingViewChoices,
  settled: PendingViewChoice,
  rows: readonly ViewChoiceLiveRow[],
): PendingViewChoices {
  const { key, workspaceId } = settled.write;
  const places = pending.get(key);

  if (places?.get(workspaceId) !== settled) return pending;
  const kept = new Map(places).set(workspaceId, { ...settled, keptOver: rows });

  return viewChoicesRead(new Map(pending).set(key, kept), rows);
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
