/**
 * page-versions-kept.ts -- the last version of each page the iPhone read, kept on the account's disk so the page opens from it before the service answers.
 *
 * A page's version is never written again, so one kept under its page and
 * version is the service's word for that version for good, and an ask for
 * it is answered from here without asking the service, after a launch as
 * well as within one (`kept-content.ts` answers within one alone), and only
 * through the task it was read through. Each
 * page keeps the version last read of it, one ask for another version
 * reading the service and keeping that one in its place; a kept copy at
 * another version, or one that no longer decodes, is none, and the
 * service is read as it was before anything was kept. A read of the newest
 * asks the service, but the version kept stands to be drawn meanwhile
 * (`standing`), so a page opens drawn after a launch and its newest takes its
 * place when it lands.
 *
 * The store is the account's own (`held-kept.ts`), deleted with it at
 * sign-out. Note that only the pages of a task the account's list holds are
 * read from or kept here, since a version kept is answered without asking
 * the service, so a page of a task read outside the list is read exactly as
 * before.
 */

import { taskPageVersionAnswerSchema } from "@repo/features/page-wire";
import type { TasksPageAnswer } from "@repo/features/tasks-view";
import { Effect, Schema } from "effect";
import { type HeldKeptStore, keptHeld } from "./held-kept.js";

/**
 * How many pages are kept, and the most one may come to in characters of
 * JSON. Note that a page's HTML may run to a million characters, so the
 * bound keeps the pages read most lately at a size most pages come well
 * under, a dozen of them at most a sixth of every held read's share
 * together; a page past it is read from the service as before.
 */
const KEPT_PAGE_VERSIONS = { ENTRIES: 12, CHARACTERS: 256 * 1024 } as const;

/** A page as it is kept: the version read, and the task it was read through. */
const keptPageSchema = Schema.Struct({
  taskId: Schema.String,
  page: taskPageVersionAnswerSchema.fields.page,
});

type KeptPage = typeof keptPageSchema.Type;

/** One page as an ask names it: its task, which says whether its pages are kept, and the page. */
interface PageAsked {
  readonly taskId: string;
  readonly pageId: string;
}

interface PageVersionsKept {
  /**
   * `asked` at `version` from the kept copy where it is that version, or
   * else as `served` answers it, keeping a page `served` answers; with no
   * version, the newest as `served` answers it, kept likewise. Where its
   * task's pages are not kept, `served` alone.
   */
  readonly read: (
    asked: PageAsked,
    version: number | undefined,
    served: Effect.Effect<TasksPageAnswer>,
  ) => Effect.Effect<TasksPageAnswer>;
  /**
   * The version of `asked` kept, read through its task, without asking the
   * service, so a newest read draws it at once and swaps in the service's
   * answer when that lands; none where none is kept, or its task's pages
   * are not kept.
   */
  readonly standing: (asked: PageAsked) => Effect.Effect<TasksPageAnswer | undefined>;
}

/** The pages kept in `store`, read and kept only for a task `keeps` names. */
export function pageVersionsKept(
  store: HeldKeptStore,
  keeps: (taskId: string) => boolean,
): PageVersionsKept {
  // Note that a page is kept with the task it was read through, so a kept page answers only an ask through that task, as the service would answer it.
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

  /** How many reads were asked, and, for each page, the latest asked of those that stand kept, a read answered from the disk counting as one. */
  let asked = 0;
  const keptAsk = new Map<string, number>();

  // Note that a read stands kept only where no read asked after it stands kept already, so a read that lands late never puts back the version a later one replaced, whether that later one was read from the service or the disk, while a version opened on purpose, an older one included, is kept.
  const stands = (pageId: string, ask: number) => {
    if ((keptAsk.get(pageId) ?? 0) > ask) return false;
    keptAsk.set(pageId, ask);

    return true;
  };

  /** The page kept of `pageId`, where it was kept through `taskId`. */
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
