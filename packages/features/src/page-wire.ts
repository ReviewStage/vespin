import { PAGE_OWNER, type PageOwner, type PagePlace } from "@repo/wire/task-files";

export {
  agentPagePlaceSchema,
  PAGE_BOUNDS,
  PAGE_OWNER,
  PAGE_SHOWER,
  type PageLine,
  type PageOwner,
  type PagePlace,
  type PageShower,
  type PageVersion,
  type PageWrite,
  pageLineSchema,
  pagePlaceSchema,
  pageShowerSchema,
  pageTitleSchema,
  pageVersionNumberSchema,
  pageWriteSchema,
  taskPagePlaceSchema,
  taskPagesAnswerSchema,
  taskPageVersionAnswerSchema,
} from "@repo/wire/task-files";

export const SHOW_PAGE_TOOL_NAME = "show_page";

export const READ_PAGE_VERSION = {
  NEWEST: "newest",
} as const;

export const PAGE_FILE_EXTENSION = ".html";

const PAGE_FILE_FALLBACK = "page";

const PAGE_SLUG_CHARS = 60;

const NOT_SLUG = /[^a-z0-9]+/gu;

const EDGE_DASHES = /^-+|-+$/gu;

export function pageFileStem(title: string): string {
  return (
    title.toLowerCase().replace(NOT_SLUG, "-").slice(0, PAGE_SLUG_CHARS).replace(EDGE_DASHES, "") ||
    PAGE_FILE_FALLBACK
  );
}

export function taskPageOwner(taskId: string): PageOwner {
  return { kind: PAGE_OWNER.TASK, taskId };
}

export function agentPageOwner(agentId: string): PageOwner {
  return { kind: PAGE_OWNER.AGENT, agentId };
}

export function pagePlaceId(place: PagePlace): string {
  return "taskId" in place ? place.taskId : place.agentId;
}
