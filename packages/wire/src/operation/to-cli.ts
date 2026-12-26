import { Predicate, Schema, SchemaAST } from "effect";
import type { UnparsedWireValue, WireValue } from "../json.js";
import type { OperationTable } from "./define-operations.js";
import {
  type AnsweredOnce,
  isAnsweredOnce,
  OPERATION_STRUCTURE,
  type Operation,
} from "./operation.js";

export const CLI_VALUE = {
  TEXT: "text",
  INTEGER: "integer",
  NUMBER: "number",
  BOOLEAN: "boolean",
  SWITCH: "switch",
  CHOICE: "choice",
  LIST: "list",
  JSON: "json",
} as const;

type CliValue =
  | { readonly kind: Exclude<(typeof CLI_VALUE)[keyof typeof CLI_VALUE], "switch" | "choice"> }
  | { readonly kind: typeof CLI_VALUE.SWITCH; readonly sends: string | number | boolean }
  | { readonly kind: typeof CLI_VALUE.CHOICE; readonly choices: readonly string[] };

export const CLI_OUTPUT = {
  ROWS: "rows",
  FIELDS: "fields",
  JSON: "json",
} as const;

interface CliOutput {
  readonly format: (typeof CLI_OUTPUT)[keyof typeof CLI_OUTPUT];
  readonly at: readonly string[];
  readonly columns: readonly string[];
}

interface OperationField {
  readonly key: string;
  readonly required: boolean;
}

export interface CliInput extends OperationField {
  readonly name: string;
  readonly description: string;
  readonly value: CliValue;
  readonly sentAsText: boolean;
  readonly positional: boolean;
}

export interface CliCommandDefinition {
  readonly operation: AnsweredOnce;
  readonly command: readonly [string, ...string[]];
  readonly description: string;
  readonly inputs: readonly CliInput[];
  readonly unnamedInputs: readonly OperationField[];
  readonly requiredParts: readonly string[];
  readonly output: CliOutput;
}

type ExposedToCli = AnsweredOnce & {
  readonly expose: { readonly cli: NonNullable<NonNullable<Operation["expose"]>["cli"]> };
};

interface Field {
  readonly types: readonly SchemaAST.AST[];
  readonly required: boolean;
}

type Fields = ReadonlyMap<string, Field>;

const NO_FIELDS: Fields = new Map();

const REQUEST_PARTS: ReadonlySet<string> = new Set(["params", "query", "body"]);

const PATH_PART = "params";

const INTEGER_CHECK = "effect/schema/isInt";

const isString = Schema.is(Schema.String);
const isNumber = Schema.is(Schema.Number);
const isBigInt = Schema.is(Schema.BigInt);

const PATH_PARAMETER = /\{([^}]*)\}/gu;

function isExposedToCli(operation: Operation): operation is ExposedToCli {
  return isAnsweredOnce(operation) && operation.expose?.cli !== undefined;
}

function membersOf(ast: SchemaAST.AST): readonly SchemaAST.AST[] {
  return SchemaAST.isUnion(ast) ? ast.types.flatMap(membersOf) : [ast];
}

function isAbsent(ast: SchemaAST.AST): boolean {
  return SchemaAST.isUndefined(ast) || SchemaAST.isNull(ast);
}

function fieldsOf(ast: SchemaAST.AST): Fields {
  const members = membersOf(ast);
  const structs = members.filter(SchemaAST.isObjects);

  const names = new Set(
    structs.flatMap((struct) => struct.propertySignatures.map(({ name }) => String(name))),
  );

  return new Map(
    [...names].map((name) => {
      const found = structs.flatMap((struct) =>
        struct.propertySignatures.filter((property) => String(property.name) === name),
      );

      return [
        name,
        {
          types: found.map(({ type }) => type),
          required:
            found.length === members.length &&
            found.every(({ type }) => !SchemaAST.isOptional(type)),
        },
      ];
    }),
  );
}

function requestParts(operation: Operation, ast: SchemaAST.AST): Fields {
  if (operation.inputStructure !== OPERATION_STRUCTURE.DETAILED) return NO_FIELDS;

  return new Map(
    [...fieldsOf(ast)].filter(
      ([name, { types }]) => REQUEST_PARTS.has(name) && !types.every(SchemaAST.isUnknown),
    ),
  );
}

function inputFields(operation: Operation, ast: SchemaAST.AST): Fields {
  if (operation.inputStructure !== OPERATION_STRUCTURE.DETAILED) return fieldsOf(ast);

  return new Map(
    [...requestParts(operation, ast)].flatMap(([part, held]) =>
      held.types.flatMap((type) =>
        [...fieldsOf(type)].map(
          ([name, field]) =>
            [`${part}.${name}`, { ...field, required: held.required && field.required }] as const,
        ),
      ),
    ),
  );
}

function isIntegral(check: SchemaAST.Check<never>): boolean {
  return (
    check.annotations?.representation?.id === INTEGER_CHECK ||
    (Predicate.isTagged(check, "FilterGroup") && check.checks.some(isIntegral))
  );
}

function isTextual(ast: SchemaAST.AST): boolean {
  return SchemaAST.isString(ast) || (SchemaAST.isLiteral(ast) && isString(ast.literal));
}

function isTextList(ast: SchemaAST.AST): boolean {
  return (
    SchemaAST.isArrays(ast) &&
    [...ast.elements, ...ast.rest].every((item) => membersOf(item).every(isTextual))
  );
}

function presentTypes(types: readonly SchemaAST.AST[]): readonly SchemaAST.AST[] {
  return types.flatMap(membersOf).filter((type) => !isAbsent(type));
}

function literalValue(literals: readonly SchemaAST.LiteralValue[]): CliValue {
  const [only, ...others] = new Set(literals);

  if (only !== undefined && !isBigInt(only) && others.length === 0) {
    return { kind: CLI_VALUE.SWITCH, sends: only };
  }

  const choices = literals.filter(isString);

  return choices.length === literals.length
    ? { kind: CLI_VALUE.CHOICE, choices: [...new Set(choices)] }
    : { kind: CLI_VALUE.JSON };
}

function cliValue(types: readonly SchemaAST.AST[]): CliValue {
  const present = presentTypes(types);

  if (present.length === 0) return { kind: CLI_VALUE.JSON };

  if (present.every(SchemaAST.isLiteral)) {
    return literalValue(present.map(({ literal }) => literal));
  }

  if (present.every(isTextual)) return { kind: CLI_VALUE.TEXT };

  if (present.every(SchemaAST.isBoolean)) return { kind: CLI_VALUE.BOOLEAN };

  if (present.every(SchemaAST.isNumber)) {
    const integral = present.every(({ checks = [] }) => checks.some(isIntegral));

    return { kind: integral ? CLI_VALUE.INTEGER : CLI_VALUE.NUMBER };
  }

  return { kind: present.every(isTextList) ? CLI_VALUE.LIST : CLI_VALUE.JSON };
}

function pathInputs({ path, inputStructure }: Operation): readonly string[] {
  const names = [...path.matchAll(PATH_PARAMETER)].map(([, name = ""]) => name);

  return inputStructure === OPERATION_STRUCTURE.DETAILED
    ? names.map((name) => `${PATH_PART}.${name}`)
    : names;
}

function isScalar({ types }: Field): boolean {
  const present = presentTypes(types);

  return (
    present.length > 0 &&
    present.every(
      (type) => isTextual(type) || SchemaAST.isNumber(type) || SchemaAST.isBoolean(type),
    )
  );
}

function shownAs(format: CliOutput["format"], at: readonly string[], fields: Fields): CliOutput {
  const columns = [...fields].flatMap(([name, field]) => (isScalar(field) ? [name] : []));

  return columns.length === 0 ? { format: CLI_OUTPUT.JSON, at, columns } : { format, at, columns };
}

function rowFields(types: readonly SchemaAST.AST[]): Fields | undefined {
  const [list, ...others] = presentTypes(types);

  if (list === undefined || others.length > 0 || !SchemaAST.isArrays(list)) return undefined;
  const [item] = list.rest;

  if (item === undefined) return undefined;
  const fields = fieldsOf(item);

  return fields.size === 0 ? undefined : fields;
}

function outputOf({ output, outputStructure }: Operation): CliOutput {
  const answered = SchemaAST.toType(output.ast);
  const detailed = outputStructure === OPERATION_STRUCTURE.DETAILED;
  const at = detailed ? ["body"] : [];
  const types = detailed ? (fieldsOf(answered).get("body")?.types ?? []) : [answered];
  const rows = rowFields(types);

  if (rows !== undefined) return shownAs(CLI_OUTPUT.ROWS, at, rows);

  const [struct, ...others] = presentTypes(types);
  const fields = struct === undefined || others.length > 0 ? NO_FIELDS : fieldsOf(struct);

  const lists = [...fields].flatMap(([name, field]) => {
    const held = rowFields(field.types);

    return held === undefined ? [] : [{ name, held }];
  });

  const [list, ...further] = lists;

  if (list !== undefined && further.length === 0) {
    return shownAs(CLI_OUTPUT.ROWS, [...at, list.name], list.held);
  }

  return [...fields.values()].every(isScalar)
    ? shownAs(CLI_OUTPUT.FIELDS, at, fields)
    : { format: CLI_OUTPUT.JSON, at, columns: [] };
}

function definitionOf(operation: ExposedToCli): CliCommandDefinition {
  const { command, description, flagByInput } = operation.expose.cli;
  const shown = command.join(" ");
  const typed = operation.input === undefined ? undefined : SchemaAST.toType(operation.input.ast);
  const fields = typed === undefined ? NO_FIELDS : inputFields(operation, typed);

  const encoded =
    operation.input === undefined
      ? NO_FIELDS
      : inputFields(operation, SchemaAST.toEncoded(operation.input.ast));

  const inPath = pathInputs(operation);

  const inputs = Object.entries(flagByInput).map(([key, flag]): CliInput => {
    const field = fields.get(key);

    if (field === undefined) throw new Error(`${operation.name} has no input ${key} for ${shown}`);

    return {
      key,
      name: flag.name,
      description: flag.description,
      required: field.required,
      value: cliValue(field.types),
      sentAsText: presentTypes(encoded.get(key)?.types ?? []).every(isTextual),
      positional: inPath.includes(key),
    };
  });

  const names = inputs.map(({ name }) => name);
  const repeated = names.find((name, index) => names.indexOf(name) !== index);

  if (repeated !== undefined) throw new Error(`${shown} takes ${repeated} twice`);

  return {
    operation,
    command,
    description,
    inputs: [
      ...inputs
        .filter(({ positional }) => positional)
        .toSorted((one, other) => inPath.indexOf(one.key) - inPath.indexOf(other.key)),
      ...inputs.filter(({ positional }) => !positional),
    ],
    unnamedInputs: [...fields].flatMap(([key, { required }]) =>
      Object.hasOwn(flagByInput, key) ? [] : [{ key, required }],
    ),
    requiredParts:
      typed === undefined
        ? []
        : [...requestParts(operation, typed)].flatMap(([part, { required }]) =>
            required ? [part] : [],
          ),
    output: outputOf(operation),
  };
}

export function toCli(table: OperationTable): readonly CliCommandDefinition[] {
  const taken = new Map<string, string>();

  return Object.values(table)
    .filter(isExposedToCli)
    .map((operation) => {
      const command = operation.expose.cli.command.join(" ");
      const holder = taken.get(command);

      if (holder !== undefined) {
        throw new Error(`${holder} and ${operation.name} both declare the command ${command}`);
      }

      taken.set(command, operation.name);

      return definitionOf(operation);
    });
}

export function cliRequest(
  { operation, inputs, requiredParts }: CliCommandDefinition,
  values: ReadonlyMap<string, WireValue>,
): UnparsedWireValue {
  if (operation.input === undefined) return undefined;
  const textKeys = new Set(inputs.flatMap(({ key, sentAsText }) => (sentAsText ? [key] : [])));

  const sent = [...values].map(
    ([key, value]) => [key, textKeys.has(key) && isNumber(value) ? String(value) : value] as const,
  );

  if (operation.inputStructure !== OPERATION_STRUCTURE.DETAILED) return Object.fromEntries(sent);
  const parts = new Map(requiredParts.map((part) => [part, {}]));

  for (const [key, value] of sent) {
    const dot = key.indexOf(".");
    const part = key.slice(0, dot);

    parts.set(part, { ...parts.get(part), [key.slice(dot + 1)]: value });
  }

  return Object.fromEntries(parts);
}
