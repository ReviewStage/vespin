import { Data, Effect, Schema } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { HTTP_METHOD } from "../json.js";
import { literalsReadingUnknown } from "../lenient-read.js";
import {
  defineOperations,
  mutation,
  OPERATION_PART,
  OPERATION_SCOPE,
  OperationMismatch,
  type OperationSent,
  type OperationTransport,
  operationClient,
  query,
  stream,
} from "./index.js";

const COLOR = { PLAIN: "plain", RED: "red" } as const;

const noteSchema = Schema.Struct({
  id: Schema.String,
  at: Schema.DateFromString,
  color: literalsReadingUnknown(Object.values(COLOR), COLOR.PLAIN),
});

const moveSchema = Schema.Struct({ id: Schema.NonEmptyString, at: Schema.DateFromString });

const shared = { scope: OPERATION_SCOPE.TASK, since: 38, output: noteSchema } as const;

const operations = defineOperations([
  query({
    ...shared,
    name: "notes.latest",
    method: HTTP_METHOD.GET,
    path: "/fixture/notes/latest",
  }),
  mutation({
    ...shared,
    name: "notes.move",
    method: HTTP_METHOD.PATCH,
    path: "/fixture/notes/{id}",
    input: moveSchema,
  }),
  stream({
    ...shared,
    name: "notes.tail",
    method: HTTP_METHOD.GET,
    path: "/fixture/notes/{id}/tail",
    input: Schema.Struct({ id: Schema.String }),
  }),
]);

const AT = "2026-12-24T00:00:00.000Z";

const moved = { id: "note-1", at: new Date(AT) };

const KEYED = { idempotencyKey: "key-1" };

class Refused extends Data.TaggedError("Refused")<{ readonly status: number }> {}

function clientAnswering(answer: Effect.Effect<unknown, Refused>) {
  const sent: { readonly name: string; readonly input: unknown; readonly sent: OperationSent }[] =
    [];

  const transport: OperationTransport<Refused, never> = ({ name }, input, options) => {
    sent.push({ name, input, sent: options });

    return answer;
  };

  return { client: operationClient(operations, transport), sent };
}

describe("operationClient", () => {
  it("sends an operation its encoded input and answers its decoded output", async () => {
    const { client, sent } = clientAnswering(
      Effect.succeed({ id: "note-1", at: AT, color: COLOR.RED, addedLater: true }),
    );

    const note = { ...moved, color: COLOR.RED };

    expect(await Effect.runPromise(client["notes.move"](moved, KEYED))).toEqual(note);
    expect(await Effect.runPromise(client["notes.latest"]())).toEqual(note);
    expect(sent).toEqual([
      { name: "notes.move", input: { id: "note-1", at: AT }, sent: KEYED },
      { name: "notes.latest", input: undefined, sent: {} },
    ]);
    expectTypeOf(client["notes.move"]).returns.toEqualTypeOf<
      Effect.Effect<typeof noteSchema.Type, Refused | OperationMismatch>
    >();
    expectTypeOf(client["notes.move"]).parameters.toEqualTypeOf<
      [input: typeof moveSchema.Type, sent: { readonly idempotencyKey: string }]
    >();
    expectTypeOf(client["notes.latest"]).parameters.toEqualTypeOf<[]>();
  });

  it("sends what goes beside the input of a mutation that takes none", async () => {
    const table = defineOperations([
      mutation({ ...operations["notes.move"], name: "notes.clear", input: undefined }),
    ]);

    const sent: OperationSent[] = [];

    const client = operationClient(table, (_operation, _input, options) => {
      sent.push(options);

      return Effect.succeed({ id: "note-1", at: AT, color: COLOR.RED });
    });

    await Effect.runPromise(client["notes.clear"](undefined, KEYED));

    expect(sent).toEqual([KEYED]);
    expectTypeOf(client["notes.clear"]).parameters.toEqualTypeOf<
      [input: undefined, sent: { readonly idempotencyKey: string }]
    >();
  });

  it("reads a word a newer service added as the schema's tolerant reader does", async () => {
    const { client } = clientAnswering(
      Effect.succeed({ id: "note-1", at: AT, color: "ultraviolet" }),
    );

    const { color } = await Effect.runPromise(client["notes.latest"]());

    expect(color).toBe(COLOR.PLAIN);
  });

  it("fails with the transport's own error", async () => {
    const refused = new Refused({ status: 409 });
    const { client } = clientAnswering(Effect.fail(refused));

    expect(await Effect.runPromise(Effect.flip(client["notes.move"](moved, KEYED)))).toBe(refused);
  });

  it("names the operation and the part its schema refuses, and sends no refused input", async () => {
    const { client, sent } = clientAnswering(Effect.succeed({ id: "note-1" }));
    const input = client["notes.move"]({ ...moved, id: "" }, KEYED);

    expect(await Effect.runPromise(Effect.flip(input))).toEqual(
      new OperationMismatch({ operation: "notes.move", part: OPERATION_PART.INPUT }),
    );
    expect(sent).toEqual([]);
    expect(await Effect.runPromise(Effect.flip(client["notes.latest"]()))).toEqual(
      new OperationMismatch({ operation: "notes.latest", part: OPERATION_PART.OUTPUT }),
    );
  });

  it("holds no call for a stream, which a transport that answers once cannot carry", () => {
    const { client } = clientAnswering(Effect.succeed(undefined));

    expect(Object.keys(client)).toEqual(["notes.latest", "notes.move"]);
    expectTypeOf(client).not.toHaveProperty("notes.tail");
  });
});
