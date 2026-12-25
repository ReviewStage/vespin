import { optionalReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { countedNumber, wireUuidSchema } from "./service-wire.js";

export const SHOW_PAGE_TOOL_NAME = "show_page";

export const READ_PAGE_VERSION = {
  NEWEST: "newest",
} as const;

export const PAGE_BOUNDS = {
  MAX_TITLE_CHARS: 80,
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

export const pageVersionNumberSchema = EffectSchema.Int.check(
  EffectSchema.isGreaterThanOrEqualTo(1),
);

export const pageWriteSchema = EffectSchema.Struct({
  pageId: EffectSchema.optionalKey(wireUuidSchema),
  title: pageTitleSchema,
  html: pageHtmlSchema,
});

export type PageWrite = typeof pageWriteSchema.Type;

export const PAGE_SHOWER = {
  AGENT: "agent",
} as const;

export const pageShowerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(PAGE_SHOWER.AGENT),
  agentId: wireUuidSchema,
});

export type PageShower = typeof pageShowerSchema.Type;

export const pageLineSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  title: pageTitleSchema,
  version: pageVersionNumberSchema,
  at: countedNumber,
  shownBy: optionalReadingUnknown(pageShowerSchema),
});

export type PageLine = typeof pageLineSchema.Type;

export const taskPagesAnswerSchema = EffectSchema.Struct({
  pages: EffectSchema.Array(pageLineSchema),
});

const pageVersionSchema = EffectSchema.Struct({
  ...pageLineSchema.fields,
  html: pageHtmlSchema,
});

export type PageVersion = typeof pageVersionSchema.Type;

export const taskPageVersionAnswerSchema = EffectSchema.Struct({ page: pageVersionSchema });

export const PAGE_OWNER = {
  TASK: "task",
  AGENT: "agent",
} as const;

export type PageOwner =
  | { readonly kind: typeof PAGE_OWNER.TASK; readonly taskId: string }
  | { readonly kind: typeof PAGE_OWNER.AGENT; readonly agentId: string };

export function taskPageOwner(taskId: string): PageOwner {
  return { kind: PAGE_OWNER.TASK, taskId };
}

export function agentPageOwner(agentId: string): PageOwner {
  return { kind: PAGE_OWNER.AGENT, agentId };
}

export const taskPagePlaceSchema = EffectSchema.Struct({ taskId: EffectSchema.NonEmptyString });

export const agentPagePlaceSchema = EffectSchema.Struct({ agentId: EffectSchema.NonEmptyString });

export const pagePlaceSchema = EffectSchema.Union([taskPagePlaceSchema, agentPagePlaceSchema]);

export type PagePlace = typeof pagePlaceSchema.Type;

export function pagePlaceId(place: PagePlace): string {
  return "taskId" in place ? place.taskId : place.agentId;
}
