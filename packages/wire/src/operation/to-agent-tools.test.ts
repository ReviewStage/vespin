import { Effect, Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { HTTP_METHOD, type UnparsedWireValue } from "../json.js";
import { Viewer } from "../viewer.js";
import {
  agentToolDispatcher,
  defineOperations,
  exactBodyInput,
  mutation,
  OPERATION_PART,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  OperationMismatch,
  query,
  toAgentTools,
  UnknownAgentTool,
} from "./index.js";

const shared = { scope: OPERATION_SCOPE.TASK, since: 38 } as const;

const list = query({
  ...shared,
  name: "notes.list",
  method: HTTP_METHOD.GET,
  path: "/fixture/notes",
  output: Schema.Array(Schema.String),
  expose: { agentTool: { name: "list_notes", description: "Lists the notes." } },
});

const change = mutation({
  ...shared,
  name: "notes.change",
  method: HTTP_METHOD.PATCH,
  path: "/fixture/notes/{id}",
  input: exactBodyInput(
    Schema.Struct({ id: Schema.String }),
    Schema.Struct({ size: Schema.NumberFromString }),
  ),
  inputStructure: OPERATION_STRUCTURE.DETAILED,
  output: Schema.Struct({ by: Schema.String, size: Schema.NumberFromString }),
  expose: { agentTool: { name: "change_note", description: "Changes a note." } },
});

const remove = mutation({
  ...shared,
  name: "notes.remove",
  method: HTTP_METHOD.DELETE,
  path: "/fixture/notes/{id}",
  input: Schema.Struct({ id: Schema.String }),
  output: Schema.String,
});

const table = defineOperations([list, change, remove]);

const viewer = Viewer.cases.Agent.make({
  agentId: "agent",
  userId: "member",
  scope: { taskId: null, repository: null },
  side: { soleReader: null, seesPrivate: false, privateManagerId: null },
});

const dispatch = agentToolDispatcher(table, {
  "notes.list": () => Effect.succeed(["one"]),
  "notes.change": ({ agentId }, { body }) => Effect.succeed({ by: agentId, size: body.size + 1 }),
});

describe("toAgentTools", () => {
  it("builds a tool from each operation exposed to agents, a request's described parts its input", () => {
    const strict = { type: "object", additionalProperties: false };

    expect(toAgentTools(table)).toEqual([
      {
        operation: "notes.list",
        name: "list_notes",
        description: "Lists the notes.",
        inputSchema: Result.succeed({ ...strict, properties: {}, required: [] }),
      },
      {
        operation: "notes.change",
        name: "change_note",
        description: "Changes a note.",
        inputSchema: Result.succeed({
          ...strict,
          properties: {
            params: { ...strict, properties: { id: { type: "string" } }, required: ["id"] },
            body: { ...strict, properties: { size: { type: "string" } }, required: ["size"] },
          },
          required: ["params", "body"],
        }),
      },
    ]);
  });

  it("refuses two operations under one tool name", () => {
    const again = query({ ...list, name: "notes.again", path: "/fixture/again" });

    expect(() => toAgentTools(defineOperations([list, again]))).toThrow(
      "notes.list and notes.again both declare the agent tool list_notes",
    );
  });
});

describe("agentToolDispatcher", () => {
  it("hands the operation's handler the agent and the decoded input", async () => {
    const input = { params: { id: "note" }, body: { size: "1" } };

    expect(await Effect.runPromise(dispatch(viewer, "change_note", input))).toEqual({
      by: "agent",
      size: "2",
    });
    expect(await Effect.runPromise(dispatch(viewer, "list_notes", {}))).toEqual(["one"]);
  });

  it("refuses an input past the operation's schema and a tool nothing exposes", async () => {
    const refusalOf = (tool: string, input: UnparsedWireValue) =>
      Effect.runPromise(Effect.flip(dispatch(viewer, tool, input)));

    const extra = { params: { id: "note" }, body: { size: "1", color: "red" } };

    expect(await refusalOf("change_note", extra)).toEqual(
      new OperationMismatch({ operation: "notes.change", part: OPERATION_PART.INPUT }),
    );
    expect(await refusalOf("remove_note", { id: "note" })).toEqual(
      new UnknownAgentTool({ tool: "remove_note" }),
    );
  });
});
