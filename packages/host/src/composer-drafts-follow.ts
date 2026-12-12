import {
  COMPOSER_DRAFTS_READ,
  type ComposerDraftLiveAnswer,
  type ComposerDraftLiveRow,
} from "@repo/features/composer-draft-live";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { type EntityPool, type FieldChange, fieldKind, type RowKind } from "@repo/sync";
import { Effect, Equal, Predicate, type Scope } from "effect";
import { type AppComposerDrafts, NO_KEYS_HELD } from "./app-state.js";
import { NOT_STORED } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

const PLAIN = fieldKind((row: ComposerDraftLiveRow) => row.id);

const COMPOSER_DRAFT_ROW: RowKind<ComposerDraftLiveRow, FieldChange<ComposerDraftLiveRow>> = {
  key: PLAIN.key,
  drawn: (change, row) => {
    if (Predicate.isFunction(change) || row === undefined) return PLAIN.drawn(change, row);

    return Equal.equals(row, change.made) ? undefined : change.made;
  },
};

export interface ComposerDraftsFollowDependencies {
  readonly seal: (
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<ComposerDraftLiveAnswer | LiveReadUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppComposerDrafts) => void;
}

export function heldComposerDrafts(
  dependencies: ComposerDraftsFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.COMPOSER_DRAFTS, string>({
    empty: NO_KEYS_HELD,
    path: (userId) => [userId],
    gate: dependencies.gate,
    follow: (userId, answers) =>
      followLiveRead(
        {
          seal: (poll, after) =>
            userId === dependencies.accountId()
              ? dependencies.seal(userId, poll, after)
              : Effect.succeed(LIVE_SIGNED_OUT),
          rows: COMPOSER_DRAFTS_READ.rows,
          part: "drafts",
          pool: dependencies.pool,
          kind: COMPOSER_DRAFT_ROW,
          endsFollow: () => false,
          beside: () => undefined,
          draw: (rows) => rows,
          adopts: () => true,
        },
        answers,
      ),
    tell: dependencies.tell,
    kept: NOT_STORED,
  });
}
