import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

export const searchDocument = (text: SQLWrapper): SQL => sql`search_doc(${text})`;

export const taskSearchDocument = (task: {
  readonly name: SQLWrapper;
  readonly description: SQLWrapper;
}): SQL =>
  sql`(setweight(${searchDocument(task.name)}, 'A') || setweight(${searchDocument(task.description)}, 'B'))`;

export const searchTrigram = (text: SQLWrapper): SQL => sql`search_trigram(${text})`;

export const trigramIndexed = (text: SQLWrapper): SQL => sql`${searchTrigram(text)} gin_trgm_ops`;
