import { readFileSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Effect, Option, Schema } from "effect";
import { AGY_FOLDER } from "./pins.js";

const AGY_ANSWERS_FOLDER = join(AGY_FOLDER.IN_HOME, "brain");

const decodeUpdate = Schema.decodeUnknownOption(
  Schema.StructWithRest(Schema.Struct({ content: Schema.Array(Schema.Json) }), [
    Schema.Record(Schema.String, Schema.Json),
  ]),
);

const decodeFiledAnswer = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("content"),
    content: Schema.Struct({
      type: Schema.Literal("resource_link"),
      name: Schema.Literal("mcp_tool_output"),
      uri: Schema.String,
    }),
  }),
);

function filedText(home: string, uri: string): string {
  const folder = realpathSync(join(home, AGY_ANSWERS_FOLDER));
  const path = realpathSync(fileURLToPath(uri));

  if (!path.startsWith(`${folder}${sep}`)) throw new Error("it lies outside agy's own folder");

  return readFileSync(path, "utf8");
}

export const withFiledAnswers = Effect.fnUntraced(function* (home: string, update: Schema.Json) {
  const read = decodeUpdate(update);

  if (Option.isNone(read)) return update;
  const content: Schema.Json[] = [];

  for (const block of read.value.content) {
    const filed = decodeFiledAnswer(block);

    if (Option.isNone(filed)) {
      content.push(block);
      continue;
    }

    content.push(
      yield* Effect.try(
        (): Schema.Json => ({
          type: "content",
          content: { type: "text", text: filedText(home, filed.value.content.uri) },
        }),
      ).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning("agent-runner: agy's filed tool answer could not be read", failure),
            block,
          ),
        ),
      ),
    );
  }

  return { ...read.value, content } satisfies Schema.Json;
});
