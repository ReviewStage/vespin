import { oc } from "@orpc/contract";
import { openapi } from "@orpc/openapi";
import { type WireRecord, WireValueSchema } from "@repo/wire";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { printedContract } from "./contract-shape.js";
import { contractBreaks } from "./contract-shape-diff.js";

type Fields = Schema.Codec<unknown, unknown>;

const input = Schema.Struct({ id: Schema.String, color: Schema.Literals(["red", "blue"]) });
const output = Schema.Struct({ name: Schema.String, size: Schema.Int });

const readPrinted = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.String, WireValueSchema)),
);

function printed(reads: Fields, answers: Fields, name = "change"): WireRecord {
  const procedure = oc
    .meta(openapi({ method: "POST", path: "/api/relays" }))
    .input(Schema.toStandardSchemaV1(reads))
    .output(Schema.flip(answers));

  return readPrinted(printedContract({ relays: { [name]: procedure } }));
}

const before = { version: 1, procedures: printed(input, output) };

function found(procedures: WireRecord, version = 1): readonly string[] {
  return contractBreaks(before, { version, procedures }).map(({ at, change }) => `${at} ${change}`);
}

test("an unchanged contract and an added optional field pass", () => {
  const wider = printed(
    Schema.Struct({ ...input.fields, note: Schema.optionalKey(Schema.String) }),
    Schema.Struct({ ...output.fields, note: Schema.optionalKey(Schema.String) }),
  );

  expect(found(before.procedures)).toEqual([]);
  expect(found(wider)).toEqual([]);
  expect(found({ ...before.procedures, ...printed(input, output, "added") })).toEqual([]);
});

test("a removed output field fails, whatever the version", () => {
  const removed = printed(input, Schema.Struct({ size: Schema.Int }));

  expect(found(removed)).toEqual(["relays.change output.name was removed"]);
  expect(found(removed, 2)).toEqual(["relays.change output.name was removed"]);
});

test("a new output shape passes once the version is raised and the old one is kept", () => {
  const renamed = Schema.Struct({ title: Schema.String, size: Schema.Int });
  const either = printed(input, Schema.Union([output, renamed]));

  const both = printed(
    input,
    Schema.Struct({ ...renamed.fields, name: Schema.optionalKey(Schema.String) }),
  );

  expect(found(either)).toEqual(["relays.change output.name was removed"]);
  expect(found(either, 2)).toEqual([]);
  expect(found(both)).toEqual(["relays.change output.name may now be absent"]);
  expect(found(both, 2)).toEqual([]);
});

test("a removed or renamed procedure fails, whatever the version", () => {
  expect(found(printed(input, output, "alter"), 2)).toEqual(["relays.change was removed"]);
});

test("an input that refuses what a client sends fails, whatever the version", () => {
  const { id, color } = input.fields;
  const required = Schema.Struct({ id, color, note: Schema.String });
  const fewerWords = Schema.Struct({ id, color: Schema.Literals(["red"]) });
  const shorter = Schema.Struct({ id: Schema.String.check(Schema.isMaxLength(8)), color });

  expect(found(printed(required, output), 2)).toEqual([
    "relays.change input.note is newly required",
  ]);
  expect(found(printed(fewerWords, output), 2)).toEqual([
    'relays.change input.color no longer accepts "blue"',
  ]);
  expect(found(printed(shorter, output), 2)).toEqual([
    "relays.change input.id narrowed its maxLength",
  ]);
  expect(found(printed(Schema.Struct({ id }), output), 2)).toEqual([
    "relays.change input.color is no longer accepted",
  ]);
  expect(found(printed(Schema.Union([input, required]), output))).toEqual([]);
});

test("an output of another type fails", () => {
  const retyped = printed(input, Schema.Struct({ ...output.fields, size: Schema.String }));

  const nullable = printed(
    input,
    Schema.Struct({ ...output.fields, size: Schema.NullOr(Schema.Int) }),
  );

  expect(found(retyped, 2)).toEqual(["relays.change output.size may now be string"]);
  expect(found(nullable)).toEqual(["relays.change output.size may now be null"]);
  expect(found(nullable, 2)).toEqual([]);
});

test("a row a live read no longer fills fails", () => {
  const withRows = (fields: Fields) => ({
    "relays.list": {
      method: "GET",
      path: "/api/relays",
      input: null,
      output: null,
      rows: {
        relays: readPrinted(JSON.stringify(printed(input, fields)["relays.change"])).output ?? null,
      },
    },
  });

  expect(
    contractBreaks(
      { version: 1, procedures: withRows(output) },
      { version: 2, procedures: withRows(Schema.Struct({ size: Schema.Int })) },
    ).map(({ at }) => at),
  ).toEqual(["relays.list rows.relays.name"]);
});

test("an output kind that replaces another is held to the fields of the one it replaced", () => {
  const kind = <const Kind extends string>(name: Kind) => ({ kind: Schema.Literal(name) });
  const old = Schema.Struct({ ...kind("old"), name: Schema.String });
  const added = Schema.Struct({ ...kind("new"), size: Schema.Int });

  const since = (answers: Fields) =>
    contractBreaks(
      { version: 1, procedures: printed(input, old) },
      { version: 2, procedures: printed(input, answers) },
    ).map(({ at, change }) => `${at} ${change}`);

  expect(since(added)).toEqual(["relays.change output.name was removed"]);
  expect(since(Schema.Union([old, added]))).toEqual([]);
});

test("an input's keys outside its declared fields are compared", () => {
  const words = Schema.Record(Schema.String, Schema.String);
  const sized = Schema.Struct({ size: Schema.Int });

  const between = (from: Fields, to: Fields) =>
    contractBreaks(
      { version: 1, procedures: printed(from, output) },
      { version: 2, procedures: printed(to, output) },
    ).map(({ at, change }) => `${at} ${change}`);

  expect(between(words, Schema.Struct({}))).toEqual([
    "relays.change input{} is no longer accepted",
  ]);
  expect(between(sized, words)).toEqual([
    "relays.change input.size no longer accepts one integer it did",
  ]);
  expect(between(Schema.Struct({ note: Schema.String }), words)).toEqual([]);
});
