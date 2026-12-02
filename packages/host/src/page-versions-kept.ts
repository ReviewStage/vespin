/**
 * page-versions-kept.ts -- the last version of each page the iPhone read, kept on the account's disk so the page opens from it before the service answers.
 *
 * A page's version is never written again, so one kept under its page and
 * version is the service's word for that version for good, and an ask for
 * it is answered from here without asking the service, after a launch as
 * well as within one (`kept-content.ts` answers within one alone). Each
 * page keeps the version last read of it, one ask for another version
 * reading the service and keeping that one in its place; a kept copy at
 * another version, or one that no longer decodes, is none, and the
 * service is read as it was before anything was kept.
 *
 * The store is the account's own (`held-kept.ts`), deleted with it at
 * sign-out. Note that only the pages of a task whose workspace has
 * `EXPERIMENT.INSTANT_SURFACES` on are read from or kept here, so with it
 * off a page is read exactly as before.
 */

import type { PageVersion } from "@repo/features/page-wire";
import { taskPageVersionAnswerSchema } from "@repo/features/page-wire";
import type { TasksPageAnswer } from "@repo/features/tasks-view";
import { Effect } from "effect";
import { type HeldKeptStore, keptHeld } from "./held-kept.js";

/**
 * How many pages are kept, and the most one may come to in characters of
 * JSON. Note that a page's HTML may run to a million characters, so the
 * bound keeps the pages read most lately at a size most pages come well
 * under, a dozen of them at most a sixth of every held read's share
 * together; a page past it is read from the service as before.
 */
const KEPT_PAGE_VERSIONS = { ENTRIES: 12, CHARACTERS: 256 * 1024 } as const;

/** One page as an ask names it: its task, which says whether its workspace keeps pages, and the page. */
interface PageAsked {
  readonly taskId: string;
  readonly pageId: string;
}

interface PageVersionsKept {
  /**
   * `asked` at `version` from the kept copy where it is that version, or
   * else as `served` answers it, keeping a page `served` answers; with no
   * version, the newest as `served` answers it, kept likewise. Where its
   * task's workspace keeps no pages, `served` alone.
   */
  readonly read: (
    asked: PageAsked,
    version: number | undefined,
    served: Effect.Effect<TasksPageAnswer>,
  ) => Effect.Effect<TasksPageAnswer>;
}

/** The pages kept in `store`, read and kept only for a task `keeps` names. */
export function pageVersionsKept(
  store: HeldKeptStore,
  keeps: (taskId: string) => boolean,
): PageVersionsKept {
  const kept = keptHeld(store, {
    read: "pageVersions",
    version: 1,
    entries: KEPT_PAGE_VERSIONS.ENTRIES,
    characters: KEPT_PAGE_VERSIONS.CHARACTERS,
    keyOf: (pageId: string) => pageId,
    schema: taskPageVersionAnswerSchema.fields.page,
    keptOf: (page: PageVersion) => page,
    rowsOf: (page): PageVersion => page,
  });

  const servedAndKept = (pageId: string, served: Effect.Effect<TasksPageAnswer>) =>
    Effect.tap(served, (answer) =>
      "page" in answer && answer.page.id === pageId ? kept.keep(pageId, answer.page) : Effect.void,
    );

  return {
    read: ({ taskId, pageId }, version, served) =>
      Effect.gen(function* () {
        if (!keeps(taskId)) return yield* served;

        if (version !== undefined) {
          const page = yield* kept.loaded(pageId);

          if (page?.version === version && page.id === pageId) return { page };
        }

        return yield* servedAndKept(pageId, served);
      }),
  };
}
