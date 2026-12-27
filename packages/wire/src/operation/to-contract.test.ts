import { type AnyProcedureContract, oc } from "@orpc/contract";
import { getOpenAPIMeta } from "@orpc/openapi";
import { Schema } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { HOSTED_API_ERROR } from "../hosted-api-error.js";
import { HTTP_METHOD } from "../json.js";
import {
  defineOperations,
  exactBodyInput,
  getBodyCap,
  type HostedErrorMap,
  isMutation,
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
  stream,
  toContract,
  UNDECLARED_OUTPUT,
} from "./index.js";

const noteSchema = Schema.Struct({ id: Schema.String, at: Schema.DateFromString });

const listedSchema = Schema.Struct({ notes: Schema.Array(noteSchema) });

const REFUSALS = { [HOSTED_API_ERROR.INVALID_TOKEN]: {} };

// SAFETY: every slug of the vocabulary is given the same empty refusal.
const HOSTED = Object.fromEntries(
  Object.values(HOSTED_API_ERROR).map((slug) => [slug, {}]),
) as HostedErrorMap;

const operations = defineOperations([
  query({
    name: "notes.list",
    scope: OPERATION_SCOPE.ACCOUNT,
    since: 38,
    method: HTTP_METHOD.GET,
    path: "/fixture/notes",
    output: listedSchema,
  }),
  mutation({
    name: "notes.change",
    scope: OPERATION_SCOPE.ITEM,
    since: 38,
    method: HTTP_METHOD.PATCH,
    path: "/fixture/notes/{id}",
    input: noteSchema,
    output: noteSchema,
  }),
]);

const contract = toContract(operations, oc.errors(REFUSALS), HOSTED);

function declared(procedure: AnyProcedureContract) {
  const { inputSchemas = [], outputSchemas = [], errorMap } = procedure["~orpc"];
  const { method, path } = getOpenAPIMeta(procedure) ?? {};

  return { method, path, inputSchemas, outputSchemas, errorMap };
}

describe("toContract", () => {
  it("nests each operation under its resource with its declared path, method and schemas", () => {
    expect(Object.keys(contract)).toEqual(["notes"]);
    expect(Object.keys(contract.notes)).toEqual(["list", "change"]);
    expect(Object.values(contract.notes).map(isMutation)).toEqual([false, true]);
    expect(declared(contract.notes.list)).toEqual({
      method: HTTP_METHOD.GET,
      path: "/fixture/notes",
      inputSchemas: [],
      outputSchemas: [expect.objectContaining({ ast: Schema.flip(listedSchema).ast })],
      errorMap: REFUSALS,
    });
    expect(declared(contract.notes.change)).toEqual({
      method: HTTP_METHOD.PATCH,
      path: "/fixture/notes/{id}",
      inputSchemas: [expect.objectContaining({ ast: noteSchema.ast })],
      outputSchemas: [expect.objectContaining({ ast: Schema.flip(noteSchema).ast })],
      errorMap: REFUSALS,
    });
    expectTypeOf<keyof typeof contract>().toEqualTypeOf<"notes">();
    expectTypeOf<keyof typeof contract.notes>().toEqualTypeOf<"list" | "change">();
  });

  it("adds the refusals, body cap, status and structures an operation names, its unknown keys refused", async () => {
    const text = mutation({
      ...operations["notes.change"],
      name: "notes.text",
      path: "/fixture/notes/{id}/text",
      input: exactBodyInput(
        Schema.Struct({ id: Schema.String }),
        Schema.Struct({ text: Schema.String }),
      ),
      output: Schema.Struct({ status: Schema.Literal(201), body: noteSchema }),
      inputStructure: OPERATION_STRUCTURE.DETAILED,
      outputStructure: OPERATION_STRUCTURE.DETAILED,
      successStatus: 201,
      bodyCapBytes: 64,
      refuses: [HOSTED_API_ERROR.NOT_FOUND],
    });

    const { notes } = toContract(defineOperations([text]), oc.errors(REFUSALS), HOSTED);
    const [input] = notes.text["~orpc"].inputSchemas ?? [];
    const body = { text: "Release" };

    expect(getOpenAPIMeta(notes.text)).toMatchObject({
      inputStructure: "detailed",
      outputStructure: "detailed",
      successStatus: 201,
    });
    expect(getBodyCap(notes.text)).toBe(64);
    expect(getBodyCap(contract.notes.change)).toBeUndefined();
    expect(Object.keys(notes.text["~orpc"].errorMap)).toEqual([
      HOSTED_API_ERROR.INVALID_TOKEN,
      HOSTED_API_ERROR.NOT_FOUND,
    ]);
    expectTypeOf<keyof (typeof notes.text)["~orpc"]["errorMap"]>().toEqualTypeOf<
      typeof HOSTED_API_ERROR.INVALID_TOKEN | typeof HOSTED_API_ERROR.NOT_FOUND
    >();
    expect(await input?.["~standard"].validate({ params: { id: "1" }, body })).toEqual({
      value: { params: { id: "1" }, body },
    });
    expect(
      await input?.["~standard"].validate({ params: { id: "1" }, body: { ...body, extra: 1 } }),
    ).toHaveProperty("issues");
  });

  it("holds no procedure for a stream, which a procedure that answers once cannot carry", () => {
    const tail = stream({
      ...operations["notes.change"],
      name: "notes.tail",
      path: "/fixture/notes/{id}/tail",
    });

    const once = toContract(defineOperations([operations["notes.list"], tail]), oc, HOSTED);

    expect(Object.keys(once.notes)).toEqual(["list"]);
    expectTypeOf(once.notes).not.toHaveProperty("tail");
  });

  it("holds no input for a mutation that declares none", () => {
    const clear = mutation({
      ...operations["notes.change"],
      name: "notes.clear",
      path: "/fixture/notes/clear",
      input: undefined,
    });

    const { notes } = toContract(defineOperations([clear]), oc, HOSTED);

    expect(notes.clear["~orpc"].inputSchemas ?? []).toEqual([]);
  });

  it("holds no output for an operation whose answer is undeclared", () => {
    const report = query({
      ...operations["notes.list"],
      name: "notes.report",
      path: "/fixture/notes/report",
      output: UNDECLARED_OUTPUT,
    });

    const { notes } = toContract(defineOperations([report]), oc, HOSTED);

    expect(notes.report["~orpc"].outputSchemas ?? []).toEqual([]);
  });

  it("holds nothing for an empty table", () => {
    expect(toContract(defineOperations([]), oc, HOSTED)).toEqual({});
  });

  it("refuses an operation whose name has no resource", () => {
    const bare = query({ ...operations["notes.list"], name: "notes" });

    expect(() => toContract(defineOperations([bare]), oc, HOSTED)).toThrow(
      "Operation notes names no resource",
    );
  });
});
