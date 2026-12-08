import { descriptionCommentAnchorsSchema } from "@repo/features/description-comment-wire";
import { descriptionLastEditSchema } from "@repo/features/task-wire";
import {
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  type RowKind,
} from "@repo/sync";
import { Effect, Result, Schema, Scope, Semaphore } from "effect";

const descriptionDraftSchema = Schema.Struct({
  id: Schema.NonEmptyString,
  draft: Schema.String,
  base: Schema.String,
  anchors: Schema.optionalKey(descriptionCommentAnchorsSchema),
  current: Schema.String,
  by: Schema.optionalKey(descriptionLastEditSchema),
});

export type DescriptionDraft = typeof descriptionDraftSchema.Type;

export const DESCRIPTION_DRAFT: RowKind<DescriptionDraft, FieldChange<DescriptionDraft>> = {
  ...fieldKind<DescriptionDraft>((draft) => draft.id),
  indexed: [{ field: (draft) => draft.id }],
};

const decodeDraft = Schema.decodeUnknownResult(descriptionDraftSchema);

const isDraft = Schema.is(descriptionDraftSchema);

export interface DescriptionDrafts {
  readonly kept: (draft: DescriptionDraft) => Effect.Effect<boolean>;
  readonly settled: (taskId: string, words: string) => Effect.Effect<void>;
  readonly waiting: (draft: WaitingDraft) => Effect.Effect<boolean>;
  readonly waited: Effect.Effect<readonly DescriptionDraft[]>;
  readonly opened: Effect.Effect<void>;
  readonly forgotten: Effect.Effect<void>;
}

export interface DraftStore {
  readonly kept: (draft: DescriptionDraft) => Effect.Effect<boolean>;
  readonly settled: (taskId: string) => Effect.Effect<boolean>;
  readonly restored: Effect.Effect<readonly unknown[]>;
}

const HELD_IN_MEMORY: DraftStore = {
  kept: () => Effect.succeed(true),
  settled: () => Effect.succeed(true),
  restored: Effect.succeed([]),
};

export type WaitingDraft = Omit<DescriptionDraft, "current" | "by">;

function waitsOnSave(draft: DescriptionDraft): boolean {
  return draft.current === draft.base;
}

function laterOver(earlier: DescriptionDraft | undefined, later: DescriptionDraft) {
  if (earlier === undefined) return later;

  if (!waitsOnSave(earlier) || earlier.base !== later.draft)
    return { ...later, base: earlier.base };
  const { anchors: _anchors, ...words } = later;
  const over = { ...words, draft: earlier.draft };

  return earlier.anchors === undefined ? over : { ...over, anchors: earlier.anchors };
}

export function descriptionDrafts(
  pool: EntityPool,
  store: DraftStore = HELD_IN_MEMORY,
): Effect.Effect<DescriptionDrafts, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    let stood: HeldRows<DescriptionDraft, FieldChange<DescriptionDraft>> | undefined;
    let laid: readonly string[] = [];

    const standing = Effect.suspend(() =>
      stood === undefined
        ? Effect.tap(
            Scope.provide(scope)(
              pool.stand(DESCRIPTION_DRAFT, {
                redraw: () => Effect.void,
                confirmation: () => undefined,
                kept: ephemeral(NOT_KEPT.POOL),
                owns: true,
              }),
            ),
            (rows) =>
              Effect.sync(() => {
                stood = rows;
              }),
          )
        : Effect.succeed(stood),
    );

    const laidAs = (drafts: readonly DescriptionDraft[]) =>
      Effect.gen(function* () {
        const rows = yield* standing;
        const ids = new Set(drafts.map((draft) => draft.id));
        yield* rows.answer(drafts, { gone: laid.filter((id) => !ids.has(id)) });
        laid = [...ids];
      });

    return {
      kept: (draft) =>
        turns.withPermits(1)(
          Effect.gen(function* () {
            const earlier = pool.row(DESCRIPTION_DRAFT, draft.id);
            const merged = laterOver(isDraft(earlier) ? earlier : undefined, draft);

            if (!(yield* store.kept(merged))) return false;
            const rows = yield* standing;
            yield* rows.answer([merged], { gone: [] });
            laid = [...new Set([...laid, merged.id])];

            return true;
          }),
        ),
      waiting: (draft) =>
        turns.withPermits(1)(
          Effect.gen(function* () {
            const waits = { ...draft, current: draft.base };

            if (!(yield* store.kept(waits))) return false;
            const rows = yield* standing;
            yield* rows.answer([waits], { gone: [] });
            laid = [...new Set([...laid, waits.id])];

            return true;
          }),
        ),
      waited: Effect.sync(() =>
        laid.flatMap((id) => {
          const row = pool.row(DESCRIPTION_DRAFT, id);

          return isDraft(row) && waitsOnSave(row) ? [row] : [];
        }),
      ),
      settled: (taskId, words) =>
        turns.withPermits(1)(
          Effect.gen(function* () {
            const draft = pool.row(DESCRIPTION_DRAFT, taskId);

            if (!isDraft(draft) || draft.draft !== words) return;

            if (!(yield* store.settled(taskId))) return;
            const rows = yield* standing;
            yield* rows.answer([], { gone: [taskId] });
            laid = laid.filter((id) => id !== taskId);
          }),
        ),
      opened: turns.withPermits(1)(
        Effect.flatMap(store.restored, (stored) =>
          laidAs(
            stored.flatMap((each) => {
              const decoded = decodeDraft(each);

              return Result.isSuccess(decoded) ? [decoded.success] : [];
            }),
          ),
        ),
      ),
      forgotten: turns.withPermits(1)(laidAs([])),
    };
  });
}
