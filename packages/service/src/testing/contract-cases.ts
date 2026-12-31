import { type WireRecord, type WireValue, WireValueSchema } from "@repo/wire";
import { Option, Schema, SchemaAST } from "effect";

const MOST_CASES = 48;

const MOST_DEPTH = 6;

const HOLDS_OTHERS = [
  SchemaAST.isObjects,
  SchemaAST.isArrays,
  SchemaAST.isUnion,
  SchemaAST.isSuspend,
] as const;

const ENVELOPE: ReadonlySet<string> = new Set(["query", "headers"]);

const UUID = "0f0e0d0c-0b0a-4908-8706-050403020100";

const TEXTS = [
  "words",
  "1",
  UUID,
  "2026-12",
  "2026-12-24",
  "2026-12-24T09:00:00.000Z",
  "2026-12-24T09:00",
  "ada@app.test",
  "https://app.test/a",
  "#aabbcc",
  "UTC",
  "0 9 * * *",
  "anthropic/claude-opus-5.5",
  "WORDS_TOKEN",
  "dev.app.test",
  "ABCDFGHJ",
  "BCDF-GHJK",
  "acme/relay",
  "/words",
  "sk-ant-api03-words",
  "ghp_words",
  "a".repeat(40),
  "a".repeat(64),
  "d29yZHM=",
  "iVBORw0KGgo=",
  "data:image/png;base64,iVBORw0KGgo=",
  "UklGRgQAAABXQVZF",
] as const;

const NUMBERS = [1, 0, 4, 8, 30, 60, 1024, 1_798_000_000_000] as const;

export type NamedValues = (name: string) => readonly WireValue[] | undefined;

function decodes(ast: SchemaAST.AST): (value: WireValue) => boolean {
  const read = Schema.decodeUnknownOption(Schema.make<Schema.Codec<unknown>>(ast));

  return (value) => Option.isSome(read(value));
}

function encodedOf(ast: SchemaAST.AST): SchemaAST.AST {
  const last = ast.encoding?.at(-1);

  return last === undefined ? ast : encodedOf(last.to);
}

const SHIFTS = 3;

type Fields = readonly (readonly [name: string, cases: readonly WireValue[]])[];

const mostCases = (fields: Fields) => Math.max(1, ...fields.map(([, cases]) => cases.length));

function eachChoice(fields: Fields, shifts = SHIFTS): readonly WireRecord[] {
  const most = mostCases(fields);

  const row = (index: number, shift: number) =>
    Object.fromEntries(
      fields.flatMap(([name, cases], position) => {
        const at = (index + position * shift) % cases.length;

        return cases.slice(at, at + 1).map((value) => [name, value] as const);
      }),
    );

  return Array.from({ length: shifts }, (_, shift) =>
    Array.from({ length: most }, (_, index) => row(index, shift)),
  ).flat();
}

const everyPair = (fields: Fields) => eachChoice(fields, mostCases(fields));

function structCases(
  ast: SchemaAST.Objects,
  named: NamedValues,
  depth: number,
): readonly WireValue[] {
  const required: (readonly [string, readonly WireValue[]])[] = [];
  const optional: (readonly [string, readonly WireValue[]])[] = [];

  for (const { name, type } of ast.propertySignatures) {
    if (ENVELOPE.has(String(name)) && SchemaAST.isUnknown(encodedOf(type))) continue;
    const cases = casesOf(type, String(name), named, depth + 1);
    const mayBeLeftOut = encodedOf(type).context?.isOptional === true;

    if (cases.length > 0) (mayBeLeftOut ? optional : required).push([String(name), cases]);
    else if (!mayBeLeftOut) return [];
  }

  return [
    ...eachChoice([...required, ...optional]),
    ...eachChoice(required),
    ...optional.flatMap((field) => eachChoice([...required, field])),
    ...everyPair(required),
  ];
}

function arrayCases(
  ast: SchemaAST.Arrays,
  name: string,
  named: NamedValues,
  depth: number,
): readonly WireValue[] {
  const items = [...ast.elements, ...ast.rest].map((item) => casesOf(item, name, named, depth + 1));

  if (ast.elements.length === 0) return [...(items[0] ?? []).map((item) => [item]), []];

  return eachChoice(items.map((cases, index) => [String(index), cases])).map((item) =>
    Object.values(item),
  );
}

function candidatesOf(
  ast: SchemaAST.AST,
  name: string,
  named: NamedValues,
  depth: number,
): readonly WireValue[] {
  if (depth > MOST_DEPTH) return [];

  if (SchemaAST.isObjects(ast)) return structCases(ast, named, depth);

  if (SchemaAST.isArrays(ast)) return arrayCases(ast, name, named, depth);

  if (SchemaAST.isUnion(ast))
    return ast.types.flatMap((member) => casesOf(member, name, named, depth));

  if (SchemaAST.isSuspend(ast)) return casesOf(ast.thunk(), name, named, depth + 1);

  if (SchemaAST.isLiteral(ast)) return [ast.literal].filter(Schema.is(WireValueSchema));

  if (SchemaAST.isNull(ast)) return [null];

  if (SchemaAST.isBoolean(ast)) return [true, false];

  if (SchemaAST.isNumber(ast)) return NUMBERS;

  return SchemaAST.isUnknown(ast) ? [{}] : TEXTS;
}

function casesOf(
  ast: SchemaAST.AST,
  name: string,
  named: NamedValues,
  depth: number,
): readonly WireValue[] {
  const encoded = encodedOf(ast);
  const isLeaf = !HOLDS_OTHERS.some((holds) => holds(encoded));
  const values = isLeaf && !SchemaAST.isLiteral(encoded) ? named(name) : undefined;
  const reads = decodes(ast);

  const cases = new Map(
    (values ?? candidatesOf(encoded, name, named, depth))
      .filter(reads)
      .map((value) => [JSON.stringify(value), value]),
  );

  const isFirstEnough = isLeaf && values === undefined && !SchemaAST.isBoolean(encoded);

  return [...cases.values()].slice(0, isFirstEnough ? 1 : MOST_CASES);
}

export function encodedCases(schema: Schema.Top, named: NamedValues): readonly WireValue[] {
  return casesOf(schema.ast, "", named, 0);
}
