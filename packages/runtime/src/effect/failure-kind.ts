/**
 * failure-kind.ts -- a failure named for a log line by its kind alone, never by what it said.
 *
 * A log line is read wherever the deployment's logs are read, so what it may
 * say about a failure is which kind it is. An error's message, a Schema
 * issue's rendering, a statement's text, a response body, and a cause's
 * pretty print can each quote a value: a row, a prompt, a transcript's words,
 * a credential. The kind is read from the tags the failure is made of: its
 * `_tag`, or an `Error`'s `name`, and one level beneath it the tag of its
 * `reason` or `issue`, which is where a `SqlError`, an `HttpClientError`, and
 * a `SchemaError` say what went wrong. A failure that only wraps a `Cause`
 * of another — Drizzle's `EffectDrizzleQueryError` around the `SqlError` its
 * statement failed with — is named by what it wraps, since the wrapper's own
 * name says only that a statement failed. A tag is kept only when it is shaped
 * like an identifier, so a name that was given a sentence is not written
 * either.
 *
 * A `SchemaError` also says where it failed: the path to its first failing
 * leaf and that leaf's kind (`SchemaError: Composite at [1].usageWindows[0].resetsAt (InvalidType)`),
 * so a row that would not decode is named by its field. A key of the path
 * is written only where it is an array's index, or a field the failing
 * schema declares, shaped like an identifier; any other, a record's key
 * among them, since the input chose it and it may be a person's name, is
 * written `[*]`, and no value ever is.
 */
import { Cause, Match, Option, Schema, SchemaAST, type SchemaIssue } from "effect";

/** A tag as a line may carry it: one identifier, nothing shaped like a sentence or a value. */
const KIND_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** The tag effect's `SqlError` carries, the one failure whose driver error is read for a code. */
const SQL_ERROR_TAG = "SqlError";

/** A driver's error code as a line may carry it: a SQLSTATE (`57P01`) or a socket's (`ECONNRESET`), upper-case and short. */
const CODE_PATTERN = /^[A-Z0-9_]{2,32}$/;

/** What a kind reads where the failure has no tag of that shape: a thrown string, a plain object, a renamed error. */
const FAILURE_KIND = {
  INTERRUPT: "Interrupt",
  UNNAMED: "unnamed",
} as const;

/** The most keys a SchemaError's path names, past which it is cut, so a deep or cyclic tree still writes a short line. */
const MAX_PATH_KEYS = 16;

/** What a key reads where it is neither an identifier nor an array's index. */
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

/** The failure's own tag, or its error name, where either is shaped like an identifier. */
function tagOf(cause: unknown): Option.Option<string> {
  const tagged = Option.map(readTagged(cause), (read) => read._tag);

  return Option.isSome(tagged) || !(cause instanceof Error) ? tagged : readKind(cause.name);
}

/** The tag one level beneath: a `SqlError`'s or an `HttpClientError`'s reason, a `SchemaError`'s issue. */
function beneathOf(cause: unknown): Option.Option<string> {
  return Option.orElse(
    Option.map(readReason(cause), (read) => read.reason._tag),
    () => Option.map(readIssue(cause), (read) => read.issue._tag),
  );
}

/** The failure a wrapper carries as a `Cause` of its own, which is what it is named by. */
function wrappedOf(cause: unknown): Option.Option<unknown> {
  return Option.flatMap(readWrapper(cause), ({ cause: inner }) =>
    Cause.isCause(inner) && !Cause.hasInterruptsOnly(inner)
      ? Option.some(Cause.squash(inner))
      : Option.none(),
  );
}

/** The driver's own error beneath a `SqlError`, through any wrapper around it; nothing where the failure is no `SqlError`. */
function driverErrorOf(cause: unknown): Option.Option<unknown> {
  const wrapped = wrappedOf(cause);

  if (Option.isSome(wrapped)) return driverErrorOf(wrapped.value);

  return Option.map(readSqlCause(cause), (sql) => sql.reason.cause);
}

/** The fields the schema that failed declares, which alone of its keys a path may name; none for any other schema, as a record's keys are its input's. */
function declaredFieldsOf(ast: SchemaAST.AST): ReadonlySet<PropertyKey> {
  return SchemaAST.isObjects(ast)
    ? new Set(ast.propertySignatures.map((field) => field.name))
    : new Set();
}

/**
 * One key of a SchemaError's path as a line may carry it: `[3]` for an
 * index, `.name` for a field its schema declares and shaped like an
 * identifier, and `[*]` for any other, a record's key among them, since the
 * input chose it.
 */
function pathKeyOf(key: PropertyKey, fields: ReadonlySet<PropertyKey>): string {
  const index = readIndex(key);

  if (Option.isSome(index)) return `[${index.value}]`;
  const name = fields.has(key) ? readKind(key) : Option.none<string>();

  return Option.match(name, { onNone: () => UNNAMED_KEY, onSome: (field) => `.${field}` });
}

/** Where a SchemaError's issue first failed: the keys of the path to its first failing leaf as a line writes them, and that leaf's own tag. */
interface FailedLeaf {
  readonly keys: readonly string[];
  readonly leaf: string;
}

/**
 * The issue's first failing leaf, through each pointer's keys, each
 * filter's and encoding's issue, and the first of each group's issues,
 * whose schema declares the fields its pointers may name; cut at
 * `MAX_PATH_KEYS` keys.
 */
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

/** Where a SchemaError failed, as `failureKind` writes it after its kind; nothing for any other failure, or one whose issue is its own leaf. */
function schemaPlaceOf(cause: unknown): string {
  if (!Schema.isSchemaError(cause)) return "";
  const { keys, leaf } = firstLeafOf(cause.issue);
  const path = keys.slice(0, MAX_PATH_KEYS).join("").replace(/^\./, "");
  const at = path === "" ? "" : ` at ${path}`;

  return at === "" && leaf === cause.issue._tag ? "" : `${at} (${leaf})`;
}

/**
 * The failure as a few fixed words: `SqlError: ConnectionError`,
 * `TypeError`, or `unnamed` for a thrown value with no name of its own;
 * a `SchemaError` with where it failed (`schemaPlaceOf`).
 */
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

/**
 * What the driver's own error beneath a `SqlError` carries to tell it from
 * another of its kind, in a few fixed words and never a value: its `code`,
 * which is a Postgres SQLSTATE (`57P01`) or a socket's (`ECONNRESET`), as
 * `code 57P01`; or, where it has none, the error's name, as `cause Error`,
 * since a pool's own "Connection terminated" carries nothing else that is
 * safe to write; or nothing where the failure is no `SqlError`. A `SqlError`
 * is classified by its SQLSTATE, so one that reads `UnknownError` is one
 * whose code no kind of its own was made for, which is why it is read here.
 */
export function failureDetail(cause: unknown): Option.Option<string> {
  const driver = driverErrorOf(cause);

  if (Option.isNone(driver)) return Option.none();
  const code = readCode(driver.value);

  if (Option.isSome(code)) return Option.some(`code ${code.value.code}`);
  const name = driver.value instanceof Error ? readKind(driver.value.name) : Option.none();

  return Option.some(`cause ${Option.getOrElse(name, () => FAILURE_KIND.UNNAMED)}`);
}

/**
 * The code the driver's own error beneath a `SqlError` carries, a Postgres
 * SQLSTATE (`22P02`) or a socket's (`ECONNRESET`), for a caller that tells
 * one failure from another by it; nothing where the failure is no `SqlError`
 * or its driver's error carries no code of that shape.
 */
export function failureCode(cause: unknown): Option.Option<string> {
  return Option.flatMap(driverErrorOf(cause), (driver) =>
    Option.map(readCode(driver), (read) => read.code),
  );
}

/** The cause as `failureKind` names what it squashes to, or `Interrupt` where nothing failed. */
export function causeKind(cause: Cause.Cause<unknown>): string {
  return Cause.hasInterruptsOnly(cause) ? FAILURE_KIND.INTERRUPT : failureKind(Cause.squash(cause));
}
