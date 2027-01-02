import type { ViewChoiceWriteParams, ViewChoiceWrittenView } from "@repo/features/agent-view";
import { LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  VIEW_CHOICES_READ,
  type ViewChoiceLiveRow,
  type ViewChoicesLiveAnswer,
} from "@repo/features/view-choice-live";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  ROW_GONE,
  type RowKind,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, Equal, Predicate, Schema, type Scope } from "effect";
import { type AppViewChoices, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKeeping, type HeldKeptStore, keptAsIs } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

const KEPT_ACCOUNTS = 1;

const keptChoicesSchema = Schema.Array(VIEW_CHOICES_READ.parts.choices.row);

function keptViewChoices(
  store: HeldKeptStore | undefined,
): HeldKeeping<string, readonly ViewChoiceLiveRow[]> {
  return keptAsIs(store, {
    read: "viewChoices",
    version: 1,
    entries: KEPT_ACCOUNTS,
    keyOf: (userId: string) => userId,
    schema: keptChoicesSchema,
  });
}

const PLAIN = fieldKind((row: ViewChoiceLiveRow) => row.id);

const VIEW_CHOICE_ROW: RowKind<ViewChoiceLiveRow, FieldChange<ViewChoiceLiveRow>> = {
  key: PLAIN.key,
  drawn: (change, row) => {
    if (Predicate.isFunction(change) || row === undefined) return PLAIN.drawn(change, row);

    return Equal.equals(row.value, change.made.value)
      ? undefined
      : { ...row, value: change.made.value };
  },
};

export interface ViewChoicesFollowDependencies {
  readonly seal: (
    userId: string,
    poll: boolean,
    after: string | undefined,
    sync: string,
  ) => Effect.Effect<ViewChoicesLiveAnswer | LiveReadUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppViewChoices) => void;
  readonly held?: HeldKeptStore | undefined;
}

export function heldViewChoices(
  dependencies: ViewChoicesFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.VIEW_CHOICES, string>({
    slice: LIVE_READ.VIEW_CHOICES,
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: dependencies.gate,
    follow: (userId, answers) =>
      followLiveRead(
        {
          seal: (poll, after, sync) =>
            userId === dependencies.accountId()
              ? dependencies.seal(userId, poll, after, sync)
              : Effect.succeed(LIVE_SIGNED_OUT),
          rows: VIEW_CHOICES_READ.rows,
          part: "choices",
          pool: dependencies.pool,
          kind: VIEW_CHOICE_ROW,
          endsFollow: () => false,
          beside: () => undefined,
          draw: (rows) => rows,
          adopts: () => true,
        },
        answers,
      ),
    tell: dependencies.tell,
    kept: keptViewChoices(dependencies.held),
  });
}

export function viewChoiceOverRow(
  pool: EntityPool,
  write: ViewChoiceWriteParams,
): ViewChoiceWriteParams {
  const standing = pool
    .standing(VIEW_CHOICE_ROW)
    ?.drawn.toArray.find((row) => row.key === write.key && row.workspaceId === write.workspaceId);

  return standing === undefined ? write : { ...write, id: standing.id };
}

export function viewChoiceWritten(
  send: (write: ViewChoiceWriteParams) => Effect.Effect<ViewChoiceWrittenView>,
): WriteDeclaration<
  ViewChoiceLiveRow,
  FieldChange<ViewChoiceLiveRow>,
  ViewChoiceWriteParams,
  ViewChoiceWrittenView
> {
  return {
    kind: VIEW_CHOICE_ROW,
    keys: (write) => [write.id],
    change: ({ id, key, workspaceId, value }) =>
      value === null ? () => ROW_GONE : { made: { id, key, workspaceId, value } },
    send: (write) =>
      Effect.map(send(write), (answer) =>
        "failure" in answer ? { refused: answer } : { answer, txid: answer.txid },
      ),
  };
}
