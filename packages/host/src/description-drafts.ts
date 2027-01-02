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

export const descriptionDraftSchema = Schema.Struct({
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
  readonly whileSending: <Answer>(
    draft: WaitingDraft,
    send: Effect.Effect<Answer>,
    wentAs: (answer: Answer) => DraftSent,
  ) => Effect.Effect<Answer>;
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

export const DRAFT_SENT = {
  SAVED: "saved",
  UNANSWERED: "unanswered",
  REFUSED: "refused",
} as const;

type DraftSent = (typeof DRAFT_SENT)[keyof typeof DRAFT_SENT];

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

export function waitingOver(
  earlier: DescriptionDraft | undefined,
  draft: WaitingDraft,
): DescriptionDraft {
  const later = { ...draft, current: draft.base };

  if (earlier === undefined || !waitsOnSave(earlier)) return later;

  if (earlier.base === later.draft) return laterOver(earlier, later);

  return earlier.draft === later.base
    ? { ...later, base: earlier.base, current: earlier.base }
    : later;
}

interface EditOnItsWay {
  sent: DescriptionDraft;
  typedSince: WaitingDraft | undefined;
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
    let holder = {};
    const onTheirWay = new Map<string, EditOnItsWay>();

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

    const laidOne = (draft: DescriptionDraft) =>
      Effect.gen(function* () {
        if (!(yield* store.kept(draft))) return false;
        const rows = yield* standing;
        yield* rows.answer([draft], { gone: [] });
        laid = [...new Set([...laid, draft.id])];

        return true;
      });

    const rowOf = (taskId: string) => {
      const row = pool.row(DESCRIPTION_DRAFT, taskId);

      return isDraft(row) ? row : undefined;
    };

    const letGo = (taskId: string) =>
      Effect.gen(function* () {
        if (!(yield* store.settled(taskId))) return;
        const rows = yield* standing;
        yield* rows.answer([], { gone: [taskId] });
        laid = laid.filter((id) => id !== taskId);
      });

    return {
      waiting: (draft) =>
        turns.withPermits(1)(
          Effect.suspend(() => {
            const onItsWay = onTheirWay.get(draft.id);

            if (onItsWay === undefined) return laidOne(waitingOver(rowOf(draft.id), draft));
            onItsWay.typedSince = draft;

            return laidOne(waitingOver(onItsWay.sent, draft));
          }),
        ),
      whileSending: (draft, send, wentAs) =>
        Effect.gen(function* () {
          const startedFor = holder;

          const onItsWay: EditOnItsWay = {
            sent: waitingOver(rowOf(draft.id), draft),
            typedSince: undefined,
          };

          onTheirWay.set(draft.id, onItsWay);
          yield* turns.withPermits(1)(store.kept(onItsWay.sent));
          const answer = yield* send;

          yield* turns.withPermits(1)(
            Effect.suspend((): Effect.Effect<unknown> => {
              if (holder !== startedFor) return Effect.void;
              onTheirWay.delete(draft.id);
              const { sent, typedSince } = onItsWay;
              const went = wentAs(answer);

              if (went === DRAFT_SENT.UNANSWERED) {
                return laidOne(typedSince === undefined ? sent : waitingOver(sent, typedSince));
              }

              if (went === DRAFT_SENT.SAVED && typedSince !== undefined) {
                return laidOne({ ...typedSince, current: typedSince.base });
              }

              const row = rowOf(draft.id);

              if (row === undefined) return store.settled(draft.id);

              return went === DRAFT_SENT.SAVED && waitsOnSave(row) && row.base === draft.base
                ? letGo(draft.id)
                : store.kept(row);
            }),
          );

          return answer;
        }),
      kept: (draft) =>
        turns.withPermits(1)(Effect.suspend(() => laidOne(laterOver(rowOf(draft.id), draft)))),
      waited: Effect.sync(() =>
        laid.flatMap((id) => {
          const row = rowOf(id);

          return row !== undefined && waitsOnSave(row) ? [row] : [];
        }),
      ),
      settled: (taskId, words) =>
        turns.withPermits(1)(
          Effect.suspend(() => {
            const onItsWay = onTheirWay.get(taskId);

            if (onItsWay?.typedSince?.draft === words) {
              onItsWay.typedSince = undefined;

              return laidOne(onItsWay.sent);
            }

            return rowOf(taskId)?.draft === words ? letGo(taskId) : Effect.void;
          }),
        ),
      opened: turns.withPermits(1)(
        Effect.gen(function* () {
          const drafts = new Map(
            (yield* store.restored).flatMap((each) => {
              const decoded = decodeDraft(each);

              return Result.isSuccess(decoded)
                ? [[decoded.success.id, decoded.success] as const]
                : [];
            }),
          );

          for (const id of laid) {
            const row = rowOf(id);

            if (row === undefined) continue;
            const draft = waitsOnSave(row) ? waitingOver(drafts.get(id), row) : row;
            drafts.set(id, draft);
            yield* store.kept(draft);
          }

          for (const [id, onItsWay] of onTheirWay) {
            if (onItsWay.typedSince !== undefined) continue;
            onItsWay.sent = waitingOver(drafts.get(id), onItsWay.sent);
            drafts.delete(id);
            yield* store.kept(onItsWay.sent);
          }

          yield* laidAs([...drafts.values()]);
        }),
      ),
      forgotten: turns.withPermits(1)(
        Effect.suspend(() => {
          holder = {};
          onTheirWay.clear();

          return laidAs([]);
        }),
      ),
    };
  });
}
