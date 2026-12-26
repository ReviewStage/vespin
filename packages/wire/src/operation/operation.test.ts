import { Schema } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { HTTP_METHOD } from "../json.js";
import {
  call,
  defineOperations,
  mutation,
  OPERATION_KIND,
  OPERATION_SCOPE,
  type Operation,
  type OperationTable,
  query,
  servedSince,
  stream,
} from "./index.js";

const noteSchema = Schema.Struct({ id: Schema.String, text: Schema.String });

const noteIdSchema = Schema.Struct({ id: Schema.String });

const shared = { scope: OPERATION_SCOPE.TASK, since: 38, output: noteSchema } as const;

const list = query({
  ...shared,
  name: "notes.list",
  method: HTTP_METHOD.GET,
  path: "/fixture/notes",
});

const put = mutation({
  ...shared,
  name: "notes.put",
  method: HTTP_METHOD.PUT,
  path: "/fixture/notes",
  input: noteSchema,
});

const change = mutation({
  ...shared,
  name: "notes.change",
  method: HTTP_METHOD.PATCH,
  path: "/fixture/notes/{id}",
  input: noteSchema,
});

const send = call({
  ...shared,
  name: "notes.send",
  method: HTTP_METHOD.POST,
  path: "/fixture/notes/{id}/send",
  input: noteIdSchema,
});

const tail = stream({
  ...shared,
  name: "notes.tail",
  method: HTTP_METHOD.GET,
  path: "/fixture/notes/{id}/tail",
  input: noteIdSchema,
});

describe("defineOperations", () => {
  it("holds each operation under its name, two methods on one path included", () => {
    const table = defineOperations([list, put, change, send, tail]);
    const anyTable: OperationTable = table;

    expect(table).toEqual({
      "notes.list": list,
      "notes.put": put,
      "notes.change": change,
      "notes.send": send,
      "notes.tail": tail,
    });
    expect(Object.values(anyTable).map((entry) => entry.kind)).toEqual([
      OPERATION_KIND.QUERY,
      OPERATION_KIND.MUTATION,
      OPERATION_KIND.MUTATION,
      OPERATION_KIND.CALL,
      OPERATION_KIND.STREAM,
    ]);
    expectTypeOf(table["notes.put"].input).toEqualTypeOf<typeof noteSchema>();
    expectTypeOf(table["notes.put"].path).toEqualTypeOf<"/fixture/notes">();
  });

  it("refuses a duplicate name", () => {
    const again = query({ ...list, path: "/fixture/other-notes" });

    // @ts-expect-error two operations share a name
    expect(() => defineOperations([list, put, again])).toThrow("Two operations declare notes.list");
  });

  it("refuses a duplicate method and path, whatever its parameters are called", () => {
    const again = mutation({ ...change, name: "notes.edit", path: "/fixture/notes/{note}" });

    // @ts-expect-error two operations share a method and path
    expect(() => defineOperations([list, change, again])).toThrow(
      "Two operations declare PATCH /fixture/notes/{}",
    );
  });

  it("refuses at load a duplicate the types cannot see", () => {
    const entries: readonly Operation[] = [list, list];

    expect(() => defineOperations(entries)).toThrow("Two operations declare notes.list");
  });
});

describe("servedSince", () => {
  it("serves a client from the operation's version on, and none that names no version", () => {
    expect(servedSince(list, list.since - 1)).toBe(false);
    expect(servedSince(list, list.since)).toBe(true);
    expect(servedSince(list, list.since + 1)).toBe(true);
    expect(servedSince(list, undefined)).toBe(false);
  });
});

describe("mutation", () => {
  it("does not typecheck without an input schema", () => {
    // @ts-expect-error a mutation names its input
    mutation({
      ...shared,
      name: "notes.clear",
      method: HTTP_METHOD.POST,
      path: "/fixture/notes/clear",
    });
  });
});

describe("expose", () => {
  it("keeps what an operation declares for each surface", () => {
    const description = "Lists the task's notes.";

    const expose = {
      client: { description },
      agentTool: { name: "list_notes", description },
      memberTool: { name: "list_notes", description },
      cli: {
        command: ["note", "list"],
        description,
        flagByInput: { taskId: { name: "task", description: "The task's id" } },
      },
    } as const;

    const table = defineOperations([query({ ...list, expose })]);

    expect(table["notes.list"].expose).toEqual(expose);
    expectTypeOf(table["notes.list"].expose.agentTool.name).toEqualTypeOf<"list_notes">();
  });

  it("does not typecheck an agent tool without a description", () => {
    // @ts-expect-error an agent tool names its description
    query({ ...list, expose: { agentTool: { name: "list_notes" } } });
  });
});
