import { taskPageVersionAnswerSchema } from "@repo/features/page-wire";
import type { TasksPageAnswer } from "@repo/features/tasks-view";
import { Effect, Schema } from "effect";
import { type HeldKeptStore, keptHeld } from "./held-kept.js";

const KEPT_PAGE_VERSIONS = { ENTRIES: 12, CHARACTERS: 256 * 1024 } as const;

const keptPageSchema = Schema.Struct({
  taskId: Schema.String,
  page: taskPageVersionAnswerSchema.fields.page,
});

type KeptPage = typeof keptPageSchema.Type;

interface PageAsked {
  readonly taskId: string;
  readonly pageId: string;
}

interface PageVersionsKept {
  readonly read: (
    asked: PageAsked,
    version: number | undefined,
    served: Effect.Effect<TasksPageAnswer>,
  ) => Effect.Effect<TasksPageAnswer>;
  readonly standing: (asked: PageAsked) => Effect.Effect<TasksPageAnswer | undefined>;
}

export function pageVersionsKept(
  store: HeldKeptStore,
  keeps: (taskId: string) => boolean,
): PageVersionsKept {
  const kept = keptHeld(store, {
    read: "pageVersions",
    version: 2,
    entries: KEPT_PAGE_VERSIONS.ENTRIES,
    characters: KEPT_PAGE_VERSIONS.CHARACTERS,
    keyOf: (pageId: string) => pageId,
    schema: keptPageSchema,
    keptOf: (page: KeptPage) => page,
    rowsOf: (page): KeptPage => page,
  });

  let asked = 0;
  const keptAsk = new Map<string, number>();

  const stands = (pageId: string, ask: number) => {
    if ((keptAsk.get(pageId) ?? 0) > ask) return false;
    keptAsk.set(pageId, ask);

    return true;
  };

  const keptThrough = (taskId: string, pageId: string) =>
    Effect.map(kept.loaded(pageId), (standing) =>
      standing?.taskId === taskId && standing.page.id === pageId ? standing.page : undefined,
    );

  return {
    standing: ({ taskId, pageId }) =>
      keeps(taskId)
        ? Effect.map(keptThrough(taskId, pageId), (page) =>
            page === undefined ? undefined : { page },
          )
        : Effect.undefined,
    read: ({ taskId, pageId }, version, served) =>
      Effect.gen(function* () {
        if (!keeps(taskId)) return yield* served;
        asked += 1;
        const ask = asked;

        if (version !== undefined) {
          const standing = yield* keptThrough(taskId, pageId);

          if (standing?.version === version) {
            stands(pageId, ask);

            return { page: standing };
          }
        }

        const answer = yield* served;

        if ("page" in answer && answer.page.id === pageId && stands(pageId, ask)) {
          yield* kept.keep(pageId, { taskId, page: answer.page });
        }

        return answer;
      }),
  };
}
