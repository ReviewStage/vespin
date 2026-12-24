import { type AnyProcedureContract, oc } from "@orpc/contract";
import { getOpenAPIMeta } from "@orpc/openapi";
import { Schema } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { HTTP_METHOD } from "../json.js";
import { defineOperations, mutation, OPERATION_SCOPE, query, stream, toContract } from "./index.js";

const noteSchema = Schema.Struct({ id: Schema.String, at: Schema.DateFromString });

const listedSchema = Schema.Struct({ notes: Schema.Array(noteSchema) });

const REFUSALS = { "not-found": {} };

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

const contract = toContract(operations, oc.errors(REFUSALS));

function declared(procedure: AnyProcedureContract) {
  const { inputSchemas = [], outputSchemas = [], errorMap } = procedure["~orpc"];
  const { method, path } = getOpenAPIMeta(procedure) ?? {};

  return { method, path, inputSchemas, outputSchemas, errorMap };
}

describe("toContract", () => {
  it("nests each operation under its resource with its declared path, method and schemas", () => {
    expect(Object.keys(contract)).toEqual(["notes"]);
    expect(Object.keys(contract.notes)).toEqual(["list", "change"]);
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

  it("holds no procedure for a stream, which a procedure that answers once cannot carry", () => {
    const tail = stream({
      ...operations["notes.change"],
      name: "notes.tail",
      path: "/fixture/notes/{id}/tail",
    });

    const once = toContract(defineOperations([operations["notes.list"], tail]), oc);

    expect(Object.keys(once.notes)).toEqual(["list"]);
    expectTypeOf(once.notes).not.toHaveProperty("tail");
  });

  it("holds nothing for an empty table", () => {
    expect(toContract(defineOperations([]), oc)).toEqual({});
  });

  it("refuses an operation whose name has no resource", () => {
    const bare = query({ ...operations["notes.list"], name: "notes" });

    expect(() => toContract(defineOperations([bare]), oc)).toThrow(
      "Operation notes names no resource",
    );
  });
});
