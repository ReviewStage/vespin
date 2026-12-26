import { Effect, Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { HTTP_METHOD, type UnparsedWireValue } from "../json.js";
import { Viewer } from "../viewer.js";
import {
  defineOperations,
  memberToolDispatcher,
  mutation,
  OPERATION_PART,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  OperationMismatch,
  query,
  toMemberTools,
} from "./index.js";

const shared = { scope: OPERATION_SCOPE.WORKSPACE, since: 38 } as const;

const rename = mutation({
  ...shared,
  name: "notes.rename",
  method: HTTP_METHOD.POST,
  path: "/fixture/notes/rename",
  input: Schema.Struct({ name: Schema.String, workspaceId: Schema.String }),
  output: Schema.String,
  expose: { memberTool: { name: "rename_notes", description: "Renames the notes." } },
});

const remove = mutation({
  ...shared,
  name: "notes.remove",
  method: HTTP_METHOD.DELETE,
  path: "/fixture/notes",
  input: Schema.Struct({
    query: Schema.Struct({ workspaceId: Schema.optionalKey(Schema.String), id: Schema.String }),
  }),
  inputStructure: OPERATION_STRUCTURE.DETAILED,
  output: Schema.String,
  expose: { memberTool: { name: "remove_note", description: "Removes a note." } },
});

const read = query({
  ...shared,
  name: "notes.read",
  method: HTTP_METHOD.GET,
  path: "/fixture/notes/{id}",
  input: Schema.Struct({ id: Schema.String }),
  output: Schema.String,
  expose: { memberTool: { name: "read_note", description: "Reads a note." } },
});

const write = mutation({
  ...shared,
  name: "notes.write",
  method: HTTP_METHOD.PUT,
  path: "/fixture/notes",
  input: Schema.Union([
    Schema.Struct({ workspaceId: Schema.String, title: Schema.String }),
    Schema.Struct({ id: Schema.String }),
  ]),
  output: Schema.String,
  expose: { memberTool: { name: "write_note", description: "Writes a note." } },
});

const table = defineOperations([rename, remove, read, write]);

const viewer = Viewer.cases.Member.make({ userId: "member" });

const dispatch = memberToolDispatcher(
  table,
  {
    "notes.rename": ({ userId }, { workspaceId, name }) =>
      Effect.succeed(`${userId} ${workspaceId} ${name}`),
    "notes.remove": (_viewer, { query: { workspaceId = "every", id } }) =>
      Effect.succeed(`${workspaceId} ${id}`),
    "notes.read": (_viewer, { id }) => Effect.succeed(id),
    "notes.write": (_viewer, note) =>
      Effect.succeed("id" in note ? note.id : `${note.workspaceId} ${note.title}`),
  },
  ({ userId }, slug) =>
    slug === "acme" ? Effect.succeed(`${userId}'s acme`) : Effect.fail("not theirs"),
);

describe("toMemberTools", () => {
  it("takes the workspace's slug first in place of its id, wherever the operation holds it", () => {
    const strict = { type: "object", additionalProperties: false };
    const text = { type: "string" };

    const workspace = {
      type: "string",
      description: "The workspace's slug.",
      minLength: 1,
      maxLength: 48,
    };

    expect(
      toMemberTools(table).map(({ name, inputSchema }) => [name, Result.getOrThrow(inputSchema)]),
    ).toEqual([
      [
        "rename_notes",
        { ...strict, properties: { workspace, name: text }, required: ["workspace", "name"] },
      ],
      [
        "remove_note",
        {
          ...strict,
          properties: {
            workspace,
            query: { ...strict, properties: { id: text }, required: ["id"] },
          },
          required: ["query"],
        },
      ],
      ["read_note", { ...strict, properties: { id: text }, required: ["id"] }],
      [
        "write_note",
        {
          anyOf: [
            { ...strict, properties: { workspace, title: text }, required: ["workspace", "title"] },
            { ...strict, properties: { id: text }, required: ["id"] },
          ],
        },
      ],
    ]);
  });
});

describe("memberToolDispatcher", () => {
  it("hands the handler the id the viewer's slug names", async () => {
    const answer = (tool: string, input: UnparsedWireValue) =>
      Effect.runPromise(dispatch(viewer, tool, input));

    expect(await answer("rename_notes", { workspace: "acme", name: "a" })).toBe(
      "member member's acme a",
    );
    expect(await answer("remove_note", { workspace: "acme", query: { id: "n" } })).toBe(
      "member's acme n",
    );
    expect(await answer("remove_note", { query: { id: "n" } })).toBe("every n");
    expect(await answer("read_note", { id: "n" })).toBe("n");
    expect(await answer("write_note", { workspace: "acme", title: "t" })).toBe("member's acme t");
    expect(await answer("write_note", { id: "n" })).toBe("n");
  });

  it("refuses a slug the viewer does not reach, a workspace's id, and a missing workspace", async () => {
    const refusalOf = (tool: string, input: UnparsedWireValue) =>
      Effect.runPromise(Effect.flip(dispatch(viewer, tool, input)));

    const mismatch = (operation: string) =>
      new OperationMismatch({ operation, part: OPERATION_PART.INPUT });

    expect(await refusalOf("rename_notes", { workspace: "other", name: "a" })).toBe("not theirs");
    expect(await refusalOf("rename_notes", { workspaceId: "id", name: "a" })).toEqual(
      mismatch("notes.rename"),
    );
    expect(await refusalOf("remove_note", { query: { id: "n", workspaceId: "id" } })).toEqual(
      mismatch("notes.remove"),
    );
    expect(await refusalOf("rename_notes", { name: "a" })).toEqual(mismatch("notes.rename"));
  });
});
