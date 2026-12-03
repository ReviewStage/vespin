import { Cause, Match, Option, Schema, SchemaAST, type SchemaIssue } from "effect";

const KIND_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

const SQL_ERROR_TAG = "SqlError";

const CODE_PATTERN = /^[A-Z0-9_]{2,32}$/;

const FAILURE_KIND = {
  INTERRUPT: "Interrupt",
  UNNAMED: "unnamed",
} as const;

const MAX_PATH_KEYS = 16;

const UNNAMED_KEY = "[*]";

const Kind = Schema.String.check(Schema.isPattern(KIND_PATTERN));
const Tagged = Schema.Struct({ _tag: Kind });
const readKind = Schema.decodeUnknownOption(Kind);
const readTagged = Schema.decodeUnknownOption(Tagged);
const readReason = Schema.decodeUnknownOption(Schema.Struct({ reason: Tagged }));
const readIssue = Schema.decodeUnknownOption(Schema.Struct({ issue: Tagged }));

const readIndex = Schema.decodeUnknownOption(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)));

const readCode = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String.check(Schema.isPattern(CODE_PATTERN)) }),
);

const readSqlCause = Schema.decodeUnknownOption(
  Schema.Struct({
    _tag: Schema.Literal(SQL_ERROR_TAG),
    reason: Schema.Struct({ cause: Schema.Unknown }),
  }),
);

const readWrapper = Schema.decodeUnknownOption(Schema.Struct({ cause: Schema.Unknown }));

function tagOf(cause: unknown): Option.Option<string> {
  const tagged = Option.map(readTagged(cause), (read) => read._tag);

  return Option.isSome(tagged) || !(cause instanceof Error) ? tagged : readKind(cause.name);
}

function beneathOf(cause: unknown): Option.Option<string> {
  return Option.orElse(
    Option.map(readReason(cause), (read) => read.reason._tag),
    () => Option.map(readIssue(cause), (read) => read.issue._tag),
  );
}

function wrappedOf(cause: unknown): Option.Option<unknown> {
  return Option.flatMap(readWrapper(cause), ({ cause: inner }) =>
    Cause.isCause(inner) && !Cause.hasInterruptsOnly(inner)
      ? Option.some(Cause.squash(inner))
      : Option.none(),
  );
}

function driverErrorOf(cause: unknown): Option.Option<unknown> {
  const wrapped = wrappedOf(cause);

  if (Option.isSome(wrapped)) return driverErrorOf(wrapped.value);

  return Option.map(readSqlCause(cause), (sql) => sql.reason.cause);
}

function declaredFieldsOf(ast: SchemaAST.AST): ReadonlySet<PropertyKey> {
  return SchemaAST.isObjects(ast)
    ? new Set(ast.propertySignatures.map((field) => field.name))
    : new Set();
}

function pathKeyOf(key: PropertyKey, fields: ReadonlySet<PropertyKey>): string {
  const index = readIndex(key);

  if (Option.isSome(index)) return `[${index.value}]`;
  const name = fields.has(key) ? readKind(key) : Option.none<string>();

  return Option.match(name, { onNone: () => UNNAMED_KEY, onSome: (field) => `.${field}` });
}

interface FailedLeaf {
  readonly keys: readonly string[];
  readonly leaf: string;
}

function firstLeafOf(
  issue: SchemaIssue.Issue,
  keys: readonly string[] = [],
  fields: ReadonlySet<PropertyKey> = new Set(),
): FailedLeaf {
  if (keys.length >= MAX_PATH_KEYS) return { keys, leaf: issue._tag };

  return Match.value(issue).pipe(
    Match.tag("Pointer", (pointer) =>
      firstLeafOf(pointer.issue, [...keys, ...pointer.path.map((key) => pathKeyOf(key, fields))]),
    ),
    Match.tag("Filter", "Encoding", (wrapper) => firstLeafOf(wrapper.issue, keys, fields)),
    Match.tag("Composite", "AnyOf", (group): FailedLeaf => {
      const [first] = group.issues;

      return first === undefined
        ? { keys, leaf: group._tag }
        : firstLeafOf(first, keys, declaredFieldsOf(group.ast));
    }),
    Match.orElse((leaf): FailedLeaf => ({ keys, leaf: leaf._tag })),
  );
}

function schemaPlaceOf(cause: unknown): string {
  if (!Schema.isSchemaError(cause)) return "";
  const { keys, leaf } = firstLeafOf(cause.issue);
  const path = keys.slice(0, MAX_PATH_KEYS).join("").replace(/^\./, "");
  const at = path === "" ? "" : ` at ${path}`;

  return at === "" && leaf === cause.issue._tag ? "" : `${at} (${leaf})`;
}

export function failureKind(cause: unknown): string {
  const wrapped = wrappedOf(cause);

  if (Option.isSome(wrapped)) return failureKind(wrapped.value);
  const kind = tagOf(cause);

  if (Option.isNone(kind)) return FAILURE_KIND.UNNAMED;
  const beneath = beneathOf(cause);

  return Option.isNone(beneath)
    ? kind.value
    : `${kind.value}: ${beneath.value}${schemaPlaceOf(cause)}`;
}

export function failureDetail(cause: unknown): Option.Option<string> {
  const driver = driverErrorOf(cause);

  if (Option.isNone(driver)) return Option.none();
  const code = readCode(driver.value);

  if (Option.isSome(code)) return Option.some(`code ${code.value.code}`);
  const name = driver.value instanceof Error ? readKind(driver.value.name) : Option.none();

  return Option.some(`cause ${Option.getOrElse(name, () => FAILURE_KIND.UNNAMED)}`);
}

export function failureCode(cause: unknown): Option.Option<string> {
  return Option.flatMap(driverErrorOf(cause), (driver) =>
    Option.map(readCode(driver), (read) => read.code),
  );
}

export function causeKind(cause: Cause.Cause<unknown>): string {
  return Cause.hasInterruptsOnly(cause) ? FAILURE_KIND.INTERRUPT : failureKind(Cause.squash(cause));
}
