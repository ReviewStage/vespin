import { writeFile } from "node:fs/promises";
import path from "node:path";
import { argv, cwd, env, stdout } from "node:process";
import { fileURLToPath } from "node:url";
import {
  type AnyProcedureContract,
  type AnySchema,
  ProcedureContract,
  type RouterContract,
} from "@orpc/contract";
import { getOpenAPIMeta } from "@orpc/openapi";
import {
  isRecord,
  isWireArray,
  readMark,
  type WireRecord,
  type WireValue,
  WireValueSchema,
} from "@repo/wire";
import { emitJsonSchema } from "@repo/wire/effect";
import { Option, Result, Schema, SchemaAST } from "effect";
import { hostedContract } from "../src/contract/index.js";
import { procedureOutputWire } from "../src/contract/output-wire.js";
import { getLiveRows } from "../src/live-read.js";

const ANY_VALUE: WireRecord = {};

const NEVER_SENT: WireRecord = { not: {} };

const readPatternSource = Schema.decodeUnknownOption(Schema.Struct({ source: Schema.String }));

function emitted(schema: Schema.Top): Result.Result<WireRecord, unknown> {
  return Result.try(() => emitJsonSchema(schema));
}

function checked(bare: Schema.Top, checks: SchemaAST.Checks): Schema.Top {
  return bare.check(...checks);
}

function boundNode(bare: Schema.Top, check: SchemaAST.Checks[number]): WireRecord {
  return Result.getOrElse(emitted(checked(bare, [check])), (refusal) => {
    const pattern = readPatternSource(check.annotations?.representation?.payload);

    if (Option.isNone(pattern)) throw refusal;

    return { type: "string", pattern: pattern.value.source };
  });
}

function boundsApart(bare: Schema.Top, ast: SchemaAST.AST): WireRecord {
  return { allOf: (ast.checks ?? []).map((check) => boundNode(bare, check)) };
}

function objectNode(ast: SchemaAST.Objects): WireRecord {
  const [index, ...more] = ast.indexSignatures;

  if (more.length > 0) throw new Error(`${String(ast)} has more than one index signature`);

  return {
    type: "object",
    properties: Object.fromEntries(
      ast.propertySignatures.map(({ name, type }) => [String(name), wireNode(type)]),
    ),
    required: ast.propertySignatures
      .filter(({ type }) => !SchemaAST.isOptional(type))
      .map(({ name }) => String(name)),
    ...(index === undefined
      ? { additionalProperties: false }
      : { propertyNames: wireNode(index.parameter), additionalProperties: wireNode(index.type) }),
  };
}

function arrayNode(ast: SchemaAST.Arrays): WireRecord {
  const [rest, ...more] = ast.rest;

  if (more.length > 0) throw new Error(`${String(ast)} has items after its rest`);

  const nulls = Schema.Array(Schema.Null);

  const bounds = Result.getOrThrow(
    emitted(ast.checks === undefined ? nulls : checked(nulls, ast.checks)),
  );

  const list = { ...bounds, items: rest === undefined ? false : wireNode(rest) };

  return ast.elements.length === 0 ? list : { ...list, prefixItems: ast.elements.map(wireNode) };
}

function encodedNode(ast: SchemaAST.AST, wire: SchemaAST.AST): WireRecord {
  const mark = readMark(wire);

  if (mark === undefined) return wireNode(wire);

  if (!mark.tolerant || mark.inner === undefined) return wireNode(SchemaAST.toType(ast));

  const inner = wireNode(mark.inner);

  return mark.items ? { type: "array", items: inner } : inner;
}

function declaredReads(ast: SchemaAST.AST): readonly SchemaAST.Declaration["run"][] {
  const held = SchemaAST.isSuspend(ast) ? ast.thunk() : ast;

  return SchemaAST.isUnion(held)
    ? held.types.filter(SchemaAST.isDeclaration).map(({ run }) => run)
    : [];
}

const wireValueReads = declaredReads(WireValueSchema.ast);

function isWireValue(ast: SchemaAST.AST): boolean {
  return SchemaAST.isSuspend(ast) && declaredReads(ast).some((run) => wireValueReads.includes(run));
}

function wireNode(ast: SchemaAST.AST): WireRecord {
  if (isWireValue(ast) || SchemaAST.isUnknown(ast)) return ANY_VALUE;

  if (SchemaAST.isUndefined(ast) || SchemaAST.isNever(ast)) return NEVER_SENT;

  const whole = emitted(Schema.make(ast));

  if (Result.isSuccess(whole)) return whole.success;

  const wire = ast.encoding?.at(-1)?.to;

  if (wire !== undefined) return encodedNode(ast, wire);

  if (SchemaAST.isObjects(ast)) return objectNode(ast);

  if (SchemaAST.isArrays(ast)) return arrayNode(ast);

  if (SchemaAST.isUnion(ast)) return { anyOf: ast.types.map(wireNode) };

  if (SchemaAST.isString(ast)) return boundsApart(Schema.String, ast);

  if (SchemaAST.isNumber(ast)) return boundsApart(Schema.Number, ast);

  throw whole.failure;
}

function sorted(value: WireValue): WireValue {
  if (isWireArray(value)) {
    const items = value.map(sorted);

    return items.some((item) => isRecord(item) || isWireArray(item)) ? items : items.toSorted();
  }

  if (!isRecord(value)) return value;

  return Object.fromEntries(
    Object.keys(value)
      .toSorted()
      .map((key) => [key, sorted(value[key] ?? null)]),
  );
}

function inputNode(schema: AnySchema | undefined): WireRecord | null {
  if (schema === undefined) return null;

  if (!Schema.isSchema(schema)) throw new Error("an input is no Effect schema");

  return wireNode(schema.ast);
}

function describedProcedure(procedure: AnyProcedureContract): WireRecord {
  const { inputSchemas = [], outputSchemas = [] } = procedure["~orpc"];

  if (inputSchemas.length > 1 || outputSchemas.length > 1)
    throw new Error("a procedure declares more than one input or output");

  const { path: route, method } = getOpenAPIMeta(procedure) ?? {};

  if (route === undefined || method === undefined) throw new Error("it names no path or method");

  const output = procedureOutputWire(procedure);

  if (output === undefined && outputSchemas.length > 0)
    throw new Error("an output is no Effect schema");

  const described = {
    path: route,
    method,
    input: inputNode(inputSchemas[0]),
    output: output === undefined ? null : wireNode(output.ast),
  };

  const parts = getLiveRows(procedure);

  if (parts === undefined) return described;

  const rows = Object.fromEntries(
    Object.entries(parts).map(([part, { row }]) => [part, wireNode(row.ast)]),
  );

  return { ...described, rows };
}

function proceduresBeneath(
  router: RouterContract,
  keys: readonly string[],
): readonly (readonly [string, WireRecord])[] {
  if (!(router instanceof ProcedureContract))
    return Object.entries(router).flatMap(([key, child]) =>
      proceduresBeneath(child, [...keys, key]),
    );

  const name = keys.join(".");

  try {
    return [[name, describedProcedure(router)]];
  } catch (cause) {
    throw new Error(`contract-shape: ${name} cannot be shown`, { cause });
  }
}

export function printedContract(router: RouterContract): string {
  const procedures = Object.fromEntries(proceduresBeneath(router, []));

  return `${JSON.stringify(sorted(procedures), null, 2)}\n`;
}

if (argv[1] === fileURLToPath(import.meta.url)) {
  const text = printedContract(hostedContract);
  const file = argv[2];

  if (file === undefined) stdout.write(text);
  else await writeFile(path.resolve(env.INIT_CWD ?? cwd(), file), text);
}
