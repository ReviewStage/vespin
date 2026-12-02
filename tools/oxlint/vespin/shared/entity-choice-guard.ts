import { repositoryPathOf } from "./repository-path.ts";

export const ENTITY_CHOICE_GUARD_RULE = "vespin/entity-choice-through-helper";

const MOBILE_APP = "apps/mobile/";

export const ENTITY_GLYPH_TABLES: ReadonlySet<string> = new Set([
  "STATUS_MARK_SYMBOL",
  "PRIORITY_MARK_SYMBOL",
]);

export const ENTITY_GLYPH =
  /^(?:STATUS_[A-Z_]+|PRIORITY_(?!BARS$)[A-Z_]+|PERSON|UNASSIGNED|REPOSITORY)$/u;

export function isMobileSource(filename: string): boolean {
  return repositoryPathOf(filename).startsWith(MOBILE_APP);
}
