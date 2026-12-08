import { descriptionCommentAnchorsSchema } from "@repo/features/description-comment-wire";
import { descriptionLastEditSchema } from "@repo/features/task-wire";
import {
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  type RowCollection,
  type RowKind,
} from "@repo/sync";
import { Effect, Schema, Scope, Semaphore } from "effect";
import { SWITCHED_STORED } from "./sync-switches.js";
import { loadedFromDisk } from "./task-record-kept.js";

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
  stored: SWITCHED_STORED.DESCRIPTION_DRAFT,
  indexed: [{ field: (draft) => draft.id }],
};

const isDraft = Schema.is(descriptionDraftSchema);

interface Stood {
  readonly collection: RowCollection<DescriptionDraft, string>;
  readonly rows: HeldRows<DescriptionDraft, FieldChange<DescriptionDraft>>;
}

interface DescriptionDrafts {
  readonly kept: (draft: DescriptionDraft) => Effect.Effect<void>;
  readonly loaded: (taskId: string) => Effect.Effect<DescriptionDraft | undefined>;
}

export function descriptionDrafts(
  pool: EntityPool,
): Effect.Effect<DescriptionDrafts, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    let stood: Stood | undefined;

    const standing = turns.withPermits(1)(
      Effect.gen(function* () {
        const collection = yield* pool.collection(DESCRIPTION_DRAFT);

        if (stood?.collection === collection) return stood;

        const rows = yield* Scope.provide(scope)(
          pool.stand(DESCRIPTION_DRAFT, {
            redraw: () => Effect.void,
            confirmation: () => undefined,
            kept: ephemeral(NOT_KEPT.POOL),
            owns: true,
          }),
        );

        stood = { collection, rows };

        return stood;
      }),
    );

    return {
      kept: (draft) => Effect.flatMap(standing, ({ rows }) => rows.answer([draft], { gone: [] })),
      loaded: (taskId) =>
        Effect.gen(function* () {
          const { collection } = yield* standing;

          const found =
            pool.row(DESCRIPTION_DRAFT, taskId) ??
            (pool.standing(DESCRIPTION_DRAFT)?.onDisk === true
              ? yield* loadedFromDisk(collection, taskId)
              : undefined);

          return isDraft(found) ? found : undefined;
        }),
    };
  });
}
