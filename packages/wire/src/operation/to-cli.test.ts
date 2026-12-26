import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { HTTP_METHOD } from "../json.js";
import {
  CLI_OUTPUT,
  CLI_VALUE,
  type CliInput,
  cliRequest,
  defineOperations,
  exactBodyInput,
  mutation,
  OPERATION_SCOPE,
  OPERATION_STRUCTURE,
  query,
  toCli,
} from "./index.js";

const shared = { scope: OPERATION_SCOPE.TASK, since: 38 } as const;

const flag = (name: string) => ({ name, description: `The ${name}` });

const list = query({
  ...shared,
  name: "notes.list",
  method: HTTP_METHOD.GET,
  path: "/fixture/notes",
  input: Schema.Struct({
    workspaceId: Schema.String,
    before: Schema.optionalKey(Schema.NumberFromString.pipe(Schema.decodeTo(Schema.Int))),
    recursive: Schema.optionalKey(Schema.Literal("1")),
  }),
  output: Schema.Struct({
    notes: Schema.Array(
      Schema.Struct({ id: Schema.String, size: Schema.NullOr(Schema.Number), at: Schema.Unknown }),
    ),
    nextOffset: Schema.NullOr(Schema.Number),
  }),
  expose: {
    cli: {
      command: ["note", "list"],
      description: "Lists the notes.",
      flagByInput: { before: flag("before"), recursive: flag("recursive") },
    },
  },
});

const change = mutation({
  ...shared,
  name: "notes.change",
  method: HTTP_METHOD.PATCH,
  path: "/fixture/books/{book}/notes/{id}",
  input: exactBodyInput(
    Schema.Struct({ id: Schema.String, book: Schema.String }),
    Schema.Union([
      Schema.Struct({
        kind: Schema.Literal("edit"),
        text: Schema.String,
        labels: Schema.Array(Schema.String),
      }),
      Schema.Struct({ kind: Schema.Literal("place"), at: Schema.Struct({ row: Schema.Number }) }),
    ]),
  ),
  inputStructure: OPERATION_STRUCTURE.DETAILED,
  output: Schema.Struct({ id: Schema.String, pinned: Schema.Boolean }),
  expose: {
    cli: {
      command: ["note", "change"],
      description: "Changes a note.",
      flagByInput: {
        "body.text": flag("text"),
        "params.id": flag("note"),
        "params.book": flag("book"),
        "body.kind": flag("kind"),
        "body.labels": flag("label"),
        "body.at": flag("at"),
      },
    },
  },
});

const hidden = query({
  ...shared,
  name: "notes.hidden",
  method: HTTP_METHOD.GET,
  path: "/fixture/hidden",
  output: Schema.String,
});

const [listed, changed, ...others] = toCli(defineOperations([list, change, hidden]));

if (listed === undefined || changed === undefined) throw new Error("two commands are exposed");

const flagsOf = (inputs: readonly CliInput[]) =>
  inputs.map(({ name, value, required, positional }) => ({ name, value, required, positional }));

describe("toCli", () => {
  it("builds a command from each operation exposed to the CLI", () => {
    expect(others).toEqual([]);
    expect(listed).toMatchObject({
      command: ["note", "list"],
      description: "Lists the notes.",
      unnamedInputs: [{ key: "workspaceId", required: true }],
      output: { format: CLI_OUTPUT.ROWS, at: ["notes"], columns: ["id", "size"] },
    });
    expect(changed.output).toEqual({
      format: CLI_OUTPUT.FIELDS,
      at: [],
      columns: ["id", "pinned"],
    });
  });

  it("types each flag by what its input decodes to", () => {
    const optional = { required: false, positional: false };

    expect(flagsOf(listed.inputs)).toEqual([
      { name: "before", value: { kind: CLI_VALUE.INTEGER }, ...optional },
      { name: "recursive", value: { kind: CLI_VALUE.SWITCH, sends: "1" }, ...optional },
    ]);
  });

  it("takes the path's inputs by position in its order, and merges a union body's members", () => {
    const argument = { value: { kind: CLI_VALUE.TEXT }, required: true, positional: true };
    const optional = { required: false, positional: false };

    expect(flagsOf(changed.inputs)).toEqual([
      { name: "book", ...argument },
      { name: "note", ...argument },
      { name: "text", value: { kind: CLI_VALUE.TEXT }, ...optional },
      {
        name: "kind",
        value: { kind: CLI_VALUE.CHOICE, choices: ["edit", "place"] },
        required: true,
        positional: false,
      },
      { name: "label", value: { kind: CLI_VALUE.LIST }, ...optional },
      { name: "at", value: { kind: CLI_VALUE.JSON }, ...optional },
    ]);
  });

  it("refuses an input the operation lacks, one flag name twice, and one command twice", () => {
    const exposing = (command: string, flagByInput: Record<string, ReturnType<typeof flag>>) =>
      query({
        ...list,
        name: `notes.${command}`,
        path: `/fixture/${command}`,
        expose: { cli: { command: ["note", command], description: "", flagByInput } },
      });

    expect(() => toCli(defineOperations([exposing("find", { size: flag("size") })]))).toThrow(
      "notes.find has no input size for note find",
    );
    expect(() =>
      toCli(
        defineOperations([exposing("find", { before: flag("same"), recursive: flag("same") })]),
      ),
    ).toThrow("note find takes same twice");
    expect(() =>
      toCli(defineOperations([list, { ...exposing("again", {}), expose: list.expose }])),
    ).toThrow("notes.list and notes.again both declare the command note list");
  });
});

describe("cliRequest", () => {
  it("places each value where the operation reads it, in its encoded form", () => {
    expect(
      cliRequest(
        listed,
        new Map<string, string | number>([
          ["workspaceId", "acme"],
          ["before", 7],
        ]),
      ),
    ).toEqual({ workspaceId: "acme", before: "7" });
    expect(
      cliRequest(
        changed,
        new Map([
          ["params.book", "b"],
          ["params.id", "n"],
          ["body.kind", "edit"],
        ]),
      ),
    ).toEqual({ params: { book: "b", id: "n" }, body: { kind: "edit" } });
    expect(cliRequest(changed, new Map())).toEqual({ params: {}, body: {} });
  });
});
