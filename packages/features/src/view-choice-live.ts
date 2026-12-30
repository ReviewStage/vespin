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
  mode: LIVE_MODE.DELTA,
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

export function viewChoiceChosen<Key extends ViewChoiceKey>(
  rows: readonly ViewChoiceLiveRow[],
  key: Key,
  workspaceId: string | null,
  chosen: ViewChoiceValue<Key> | null,
  made: string,
): ViewChoiceWrite | undefined {
  if (Equal.equals(chosen, Option.getOrNull(viewChoiceOf(rows, key, workspaceId)))) {
    return undefined;
  }

  const standing = rows.find((row) => row.key === key && row.workspaceId === workspaceId);

  return { id: standing?.id ?? made, key, workspaceId, value: chosen };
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
