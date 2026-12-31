import type { StoredUIMessage } from "@repo/wire/ui-messages";
import { and, eq, gte, inArray, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { messagePart } from "../schemas/message-part.js";

type Part = StoredUIMessage["parts"][number];

interface PartsHolder {
  readonly id: AnyPgColumn;
}

export function heldParts(message: PartsHolder): SQL {
  return sql`${messagePart} as held where held.message_id = ${message.id}`;
}

export function partsOf(message: PartsHolder): SQL<StoredUIMessage["parts"]> {
  return sql`(select coalesce(jsonb_agg(held.part order by held.place), '[]'::jsonb) from ${heldParts(message)})`;
}

export function holdsPart(message: PartsHolder, matching: SQL): SQL<boolean> {
  return sql`exists (select 1 from ${heldParts(message)} and ${matching})`;
}

export function textOf(message: PartsHolder): SQL<string> {
  return sql`(select coalesce(string_agg(held.part ->> 'text', E'\n' order by held.place), '') from ${heldParts(message)} and held.part ->> 'type' = 'text')`;
}

export const PartOutlineSchema = Schema.Struct({
  type: Schema.String,
  id: Schema.optional(Schema.String),
  toolCallId: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
});

type PartOutline = typeof PartOutlineSchema.Type;

export function outlineOf(message: PartsHolder): SQL<readonly PartOutline[]> {
  const outline = sql`(select jsonb_strip_nulls(to_jsonb(named)) from jsonb_to_record(held.part) as named(type text, id text, "toolCallId" text, state text))`;

  return sql`(select coalesce(jsonb_agg(${outline} order by held.place), '[]'::jsonb) from ${heldParts(message)})`;
}

export interface HeldPart extends PartOutline {
  readonly place: number | undefined;
  readonly part: Part | undefined;
}

export interface HeldParts {
  readonly id: string;
  readonly stored: number;
  readonly parts: readonly HeldPart[];
}

export function storedPart(outline: PartOutline, place: number): HeldPart {
  return { ...outline, place, part: undefined };
}

export function unwrittenPart(part: Part): HeldPart {
  return {
    type: part.type,
    id: "id" in part ? part.id : undefined,
    toolCallId: "toolCallId" in part ? part.toolCallId : undefined,
    state: "state" in part ? part.state : undefined,
    place: undefined,
    part,
  };
}

type PartsWrite<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export function contentsOf(
  messageId: string,
  parts: readonly HeldPart[],
): PartsWrite<readonly Part[]> {
  const places = parts.flatMap(({ part, place }) =>
    part === undefined && place !== undefined ? [place] : [],
  );

  const reading =
    places.length === 0
      ? Effect.succeed([])
      : Database.use((db) =>
          db
            .select({ place: messagePart.place, part: messagePart.part })
            .from(messagePart)
            .where(and(eq(messagePart.messageId, messageId), inArray(messagePart.place, places))),
        );

  return Effect.flatMap(reading, (rows) => {
    const stored = new Map(rows.map(({ place, part }) => [place, part]));

    return Effect.forEach(parts, ({ part, place }) => {
      const content = part ?? (place === undefined ? undefined : stored.get(place));

      return content === undefined
        ? Effect.die(new Error("a held part has no stored row"))
        : Effect.succeed(content);
    });
  });
}

export const writeParts = /* @__PURE__ */ Effect.fnUntraced(function* ({
  id,
  stored,
  parts,
}: HeldParts): Effect.fn.Return<readonly Part[], StoreFailure, DatabaseServices> {
  const moved = parts.flatMap((held, place) => (held.place === place ? [] : [{ held, place }]));

  const written = yield* contentsOf(
    id,
    moved.map(({ held }) => held),
  );

  const rows = moved.flatMap(({ place }, index) => {
    const part = written[index];

    return part === undefined ? [] : [{ messageId: id, place, part }];
  });

  if (rows.length > 0) {
    yield* Database.use((db) =>
      db
        .insert(messagePart)
        .values(rows)
        .onConflictDoUpdate({
          target: [messagePart.messageId, messagePart.place],
          set: { part: sql`excluded.part` },
          setWhere: sql`${messagePart.part} is distinct from excluded.part`,
        }),
    );
  }

  if (stored > parts.length) {
    yield* Database.use((db) =>
      db
        .delete(messagePart)
        .where(and(eq(messagePart.messageId, id), gte(messagePart.place, parts.length))),
    );
  }

  return written;
});
