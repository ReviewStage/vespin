import { optionalReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { countedNumber, wireUuidSchema } from "./service-wire.js";

/**
 * page-wire.ts -- a plan's pages: the interactive HTML documents an agent shows the developer, each kept as its versions.
 *
 * A page is one self-contained HTML document an agent wrote for a plan, under
 * a title. Writing the same page again makes its next version rather than a
 * second page, and every version stands as it was written, so an earlier one
 * reads exactly as it was shown. Versions count from one within their page.
 *
 * The service answers a page's HTML inside JSON and never as a document of
 * its own origin, so nothing an agent wrote ever runs as vespin.dev; the Mac
 * draws it in a sandboxed frame of its own scheme.
 */

/** The tool every agent writes a page with, by the name its calls carry. */
export const SHOW_PAGE_TOOL_NAME = "show_page";

/** The version a page read names in words rather than by its number. */
export const READ_PAGE_VERSION = {
  NEWEST: "newest",
} as const;

export const PAGE_BOUNDS = {
  /** The most characters a page's title may spell. */
  MAX_TITLE_CHARS: 80,
  /** The most characters one version's HTML may spell: a document with its scripts and styles inline. */
  MAX_HTML_CHARS: 1024 * 1024,
} as const;

export const pageTitleSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(PAGE_BOUNDS.MAX_TITLE_CHARS),
);

const pageHtmlSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(PAGE_BOUNDS.MAX_HTML_CHARS),
);

/** A version's number within its page, from one. */
export const pageVersionNumberSchema = EffectSchema.Int.check(
  EffectSchema.isGreaterThanOrEqualTo(1),
);

/**
 * What an agent writes of a page: its title and whole HTML, as the next
 * version of the page it names, or as a new page's first where it names none.
 */
export const pageWriteSchema = EffectSchema.Struct({
  pageId: EffectSchema.optionalKey(wireUuidSchema),
  title: pageTitleSchema,
  html: pageHtmlSchema,
});

export type PageWrite = typeof pageWriteSchema.Type;

/** Who showed a version of a page: one of the task's coding agents. */
export const PAGE_SHOWER = {
  AGENT: "agent",
} as const;

/**
 * Who showed a version of a page: a coding agent by its id alone, so whoever
 * reads it names the agent by what its row says now, as a plan's agent edits
 * are named (`description-notes.ts`'s `descriptionAgentEditSchema`).
 */
export const pageShowerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(PAGE_SHOWER.AGENT),
  agentId: wireUuidSchema,
});

export type PageShower = typeof pageShowerSchema.Type;

/**
 * One page as its plan lists it: its newest version's number and title,
 * when that version was written, in epoch milliseconds, and who showed it.
 * Every version from one to `version` stands, so the number alone names
 * each earlier one.
 */
export const pageLineSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  title: pageTitleSchema,
  version: pageVersionNumberSchema,
  at: countedNumber,
  /** Who showed this version; absent for one shown before who showed it was kept, from a service older than it, and where a shower of a kind this build does not know did. */
  shownBy: optionalReadingUnknown(pageShowerSchema),
});

export type PageLine = typeof pageLineSchema.Type;

/** A plan's pages (GET `/api/tasks/{id}/pages`), the most recently written first. */
export const taskPagesAnswerSchema = EffectSchema.Struct({
  pages: EffectSchema.Array(pageLineSchema),
});

/** One version of a page with its HTML (GET `/api/tasks/{id}/pages/{page}/versions/{version}`), titled as that version was. */
const pageVersionSchema = EffectSchema.Struct({
  ...pageLineSchema.fields,
  html: pageHtmlSchema,
});

export type PageVersion = typeof pageVersionSchema.Type;

export const taskPageVersionAnswerSchema = EffectSchema.Struct({ page: pageVersionSchema });

/** What a page stands on: the task it was shown on, or the Manager that showed it in its chat. */
export const PAGE_OWNER = {
  TASK: "task",
  MANAGER: "manager",
} as const;

/**
 * What a page stands on, by its id: a task, whose pages every agent on it
 * and the app show and revise, or a Manager, which stands on no task and
 * shows its pages in its chat. Its rule of who may read the page is the
 * owner's.
 */
export type PageOwner =
  | { readonly kind: typeof PAGE_OWNER.TASK; readonly taskId: string }
  | { readonly kind: typeof PAGE_OWNER.MANAGER; readonly managerId: string };

/** The task as what its pages stand on. */
export function taskPageOwner(taskId: string): PageOwner {
  return { kind: PAGE_OWNER.TASK, taskId };
}

/** What a reader names a page's task by, where a page stands on a task alone, as an Inbox thread's option names it. */
export const taskPagePlaceSchema = EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString });

/**
 * What a reader names a page's owner by as it crosses to the window: a
 * task, or a Manager, by its id alone, the field naming which, as a frame's
 * address and a page's link name it.
 */
export const pagePlaceSchema = EffectSchema.Union([
  taskPagePlaceSchema,
  EffectSchema.Struct({ managerId: EffectSchema.NonEmptyString }),
]);

export type PagePlace = typeof pagePlaceSchema.Type;

/** A reader's place of a task's pages, as a surface that stands on a task alone names it. */
export type TaskPagePlace = typeof taskPagePlaceSchema.Type;

/** The id a page's owner is named by, a task's or a Manager's, which never collide, as a key of what is held of it. */
export function pagePlaceId(place: PagePlace): string {
  return "taskId" in place ? place.taskId : place.managerId;
}

/** The owner a reader's place names. */
export function pageOwnerOfPlace(place: PagePlace): PageOwner {
  return "taskId" in place
    ? { kind: PAGE_OWNER.TASK, taskId: place.taskId }
    : { kind: PAGE_OWNER.MANAGER, managerId: place.managerId };
}

/** The place a reader names an owner's pages by. */
export function pagePlaceOfOwner(owner: PageOwner): PagePlace {
  return owner.kind === PAGE_OWNER.TASK ? { taskId: owner.taskId } : { managerId: owner.managerId };
}
