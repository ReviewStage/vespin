/**
 * lenient-read.ts -- a closed value set as a client reads it from the service: a word, a kind, or an item this build does not know read as one it does, or left out, never a failed answer.
 *
 * The service deploys on merge, but a released desktop, host, CLI, or iOS
 * build reads its answers for weeks. A strict closed set in an answer
 * refuses the whole answer over one word the service gained, and the only
 * way to ship that word would be to raise the floor and make every build
 * update. So a schema a client decodes from the service reads every closed
 * set through one of these: an unknown word as a named member
 * (`literalsReadingUnknown`), an unknown value of any shape as a named
 * fallback (`readingUnknownAs`), an optional field's unknown value as
 * absent (`optionalReadingUnknown`), or an item it cannot read left out of
 * its list (`arrayReadingKnown`), where `itemKind` marks the field that says
 * what a plain record is. What a client sends keeps its plain strict
 * schema: only reading is tolerant.
 *
 * Each reader marks its encoded side (`READ_MARK`), so a walk of an
 * answer's schema (`strictReadSets`) tells a tolerant set from a strict
 * one, and the repository check walks every hosted answer with it
 * (`packages/features/scripts/strict-read-sets.ts`).
 */

import {
  Match,
  Option,
  Predicate,
  Schema,
  SchemaAST,
  SchemaGetter,
  SchemaTransformation,
} from "effect";

/** The annotation a reader's encoded side carries, saying how it reads a value it does not know. */
const READ_MARK = "vespin/read";

/** How a marked declaration reads a value it does not know: tolerantly, wrapping the schema it reads with where it has one, or strictly. */
type ReadMark =
  | {
      readonly tolerant: true;
      readonly inner: SchemaAST.AST | undefined;
      readonly items: boolean;
    }
  | { readonly tolerant: false };

/** The annotation a closed set carries where it is what an item is (`itemKind`). */
const ITEM_KIND_MARK = "vespin/itemKind";

/** A path to a strict closed set in an answer, its keys from the root, `[]` for any item of a list. */
export type ReadSetPath = string;

/** The mark a node carries, if it carries one. */
function readMark(ast: SchemaAST.AST): ReadMark | undefined {
  const mark = ast.annotations?.[READ_MARK];

  if (!Predicate.isObject(mark) || !Predicate.hasProperty(mark, "tolerant")) return undefined;

  // SAFETY: only this module writes the mark, and only as a `ReadMark`.
  return mark as ReadMark;
}

/** The records at a node's top, through unions and suspends, and its other members. */
interface TopMembers {
  readonly records: ReadonlyArray<SchemaAST.Objects>;
  readonly others: ReadonlyArray<SchemaAST.AST>;
}

/**
 * An encoded side that takes what `guard` admits, marked as reading `inner`
 * tolerantly. Note that it is typed as `Encoded`, because a write only ever
 * names a value of the schema it wraps; its guard lets any value of that
 * form in only for the decode to read it.
 */
function tolerantEncoded<Encoded>(
  guard: (input: unknown) => input is Encoded,
  inner: SchemaAST.AST,
  items: boolean,
) {
  const mark: ReadMark = { tolerant: true, inner, items };

  return Schema.declare(guard).annotate({ [READ_MARK]: mark });
}

/** Whether a node is a closed set of words: one string literal, an enum, or a union of literals. */
function isClosedSet(ast: SchemaAST.AST): boolean {
  if (SchemaAST.isLiteral(ast)) return Predicate.isString(ast.literal);

  if (SchemaAST.isEnum(ast)) return true;

  return (
    SchemaAST.isUnion(ast) &&
    ast.types.length > 0 &&
    ast.types.every(SchemaAST.isLiteral) &&
    ast.types.some(isClosedSet)
  );
}

/**
 * A literal set that reads any word, one outside `values` as `unknown`, and
 * writes only `values`. Note that its encoded side is typed as `values`
 * alone, because a write never names a word outside it, so an answer's
 * encoded type stays the one its callers hold; its guard lets any word in
 * only for the decode to read it.
 */
export function literalsReadingUnknown<const Values extends ReadonlyArray<string>>(
  values: Values,
  unknown: Values[number],
) {
  const known: ReadonlySet<string> = new Set(values);
  const mark: ReadMark = { tolerant: true, inner: undefined, items: false };

  return Schema.declare((input: unknown): input is Values[number] => Predicate.isString(input))
    .annotate({ [READ_MARK]: mark })
    .pipe(
      Schema.decodeTo(
        Schema.Literals(values),
        SchemaTransformation.transform({
          decode: (word): Values[number] => (known.has(word) ? word : unknown),
          encode: (word): Values[number] => word,
        }),
      ),
    );
}

/**
 * A schema that reads a value it cannot read, such as a kind of a tagged
 * union this build does not know, as `fallback`, and writes as `schema`
 * does. Every closed set beneath `schema` but the kinds at its top still
 * reads strictly (`strictReadSets`).
 */
export function readingUnknownAs<Type, Encoded>(
  schema: Schema.Codec<Type, Encoded>,
  fallback: Type,
) {
  const read = Schema.decodeUnknownOption(schema);
  const write = Schema.encodeSync(schema);

  return tolerantEncoded((_input: unknown): _input is Encoded => true, schema.ast, false).pipe(
    Schema.decodeTo(
      Schema.toType(schema),
      SchemaTransformation.transform({
        decode: (input): Type => Option.getOrElse(read(input), () => fallback),
        encode: (value): Encoded => write(value),
      }),
    ),
  );
}

/**
 * A list that leaves out an item it cannot read, such as one of a kind this
 * build does not know, and writes every item as `item` does. Every closed
 * set beneath an item but its kinds still reads strictly, so a new status
 * of an item is read through a reader of its own rather than taking the
 * item out of the list (`strictReadSets`).
 */
export function arrayReadingKnown<Type, Encoded>(item: Schema.Codec<Type, Encoded>) {
  const read = Schema.decodeUnknownOption(item);
  const write = Schema.encodeSync(item);

  return tolerantEncoded(
    (input: unknown): input is ReadonlyArray<Encoded> => Array.isArray(input),
    item.ast,
    true,
  ).pipe(
    Schema.decodeTo(
      Schema.Array(Schema.toType(item)),
      SchemaTransformation.transform({
        decode: (input): ReadonlyArray<Type> => input.flatMap((one) => Option.toArray(read(one))),
        encode: (items): ReadonlyArray<Encoded> => items.map((one) => write(one)),
      }),
    ),
  );
}

/**
 * An optional key that reads a value it cannot read, such as a word this
 * build does not know, as absent, and writes as `schema` does. For a field
 * whose absence already means "nothing to say", such as why a save was
 * refused where it was. Every closed set beneath `schema` but its kinds
 * still reads strictly (`strictReadSets`).
 */
export function optionalReadingUnknown<Type, Encoded>(schema: Schema.Codec<Type, Encoded>) {
  const read = Schema.decodeUnknownOption(schema);
  const write = Schema.encodeSync(schema);

  return Schema.optionalKey(
    tolerantEncoded((_input: unknown): _input is Encoded => true, schema.ast, false),
  ).pipe(
    Schema.decodeTo(Schema.optionalKey(Schema.toType(schema)), {
      decode: SchemaGetter.transformOptional((input: Option.Option<Encoded>) =>
        Option.flatMap(input, (one) => read(one)),
      ),
      encode: SchemaGetter.transformOptional((value: Option.Option<Type>) =>
        Option.map(value, (one) => write(one)),
      ),
    }),
  );
}

/**
 * A closed set marked as what an item is, such as a credential's provider,
 * so a list read through `arrayReadingKnown`, or a value read through
 * `readingUnknownAs`, takes a word it does not know as an item of a kind it
 * does not know: left out, or read as the fallback. A tagged union's tag is
 * one already; this marks a plain record's. Outside such a reader it still
 * reads strictly.
 */
export function itemKind<S extends Schema.Top>(schema: S): S["Rebuild"] {
  return schema.annotate({ [ITEM_KIND_MARK]: true });
}

/** The records at a node's top, through unions and suspends, and its other members. */
function topMembers(ast: SchemaAST.AST): TopMembers {
  if (SchemaAST.isObjects(ast)) return { records: [ast], others: [] };

  if (SchemaAST.isSuspend(ast)) return topMembers(ast.thunk());

  if (!SchemaAST.isUnion(ast)) return { records: [], others: [ast] };

  const members = ast.types.map(topMembers);

  return {
    records: members.flatMap((member) => member.records),
    others: members.flatMap((member) => member.others),
  };
}

/** The words a closed set holds. */
function wordsOf(ast: SchemaAST.AST): ReadonlyArray<unknown> {
  if (SchemaAST.isLiteral(ast)) return [ast.literal];

  if (SchemaAST.isEnum(ast)) return ast.enums.map(([, value]) => value);

  return SchemaAST.isUnion(ast) ? ast.types.flatMap(wordsOf) : [];
}

/**
 * The keys that tell top records apart: a set in every record of several
 * whose words no two records share, one record's single word, or a set
 * marked as an item's kind. Note that a set every record holds alike, such
 * as a status each of them has, tells none apart, so it is no kind and
 * still reads through a reader of its own.
 */
function kindKeys(records: ReadonlyArray<SchemaAST.Objects>): ReadonlySet<PropertyKey> {
  const [first] = records;

  const setOf = (record: SchemaAST.Objects, name: PropertyKey) =>
    record.propertySignatures.find(
      (property) => property.name === name && isClosedSet(property.type),
    )?.type;

  const tellsApart = (name: PropertyKey) => {
    const sets = records.map((record) => setOf(record, name));
    const words = sets.flatMap((set) => (set === undefined ? [] : wordsOf(set)));

    if (sets.some((set) => set === undefined)) return false;

    if (records.length === 1)
      return sets.every((set) => set !== undefined && SchemaAST.isLiteral(set));

    return new Set(words).size === words.length;
  };

  const marked = records.flatMap((record) =>
    record.propertySignatures
      .filter((property) => property.type.annotations?.[ITEM_KIND_MARK] === true)
      .map((property) => property.name),
  );

  return new Set([
    ...marked,
    ...(first?.propertySignatures ?? []).map((property) => property.name).filter(tellsApart),
  ]);
}

/**
 * The strict closed sets a schema reads, each by its path, so an answer's
 * reader can be held to none. A set read through a reader above is
 * tolerant; one a reader wraps is held to its kinds alone: the wrapped
 * value itself where it is a set, and the keys that tell its top records
 * apart (`kindKeys`). Every other set beneath those still reads strictly,
 * so a kept item never fails over a new status of its own.
 */
export function strictReadSets(schema: Schema.Top): ReadonlyArray<ReadSetPath> {
  const found = new Set<ReadSetPath>();
  // Note that only a suspend is held to one walk, because the same set may
  // stand at many paths, and only a suspend can lead back to itself.
  const suspended = new Set<SchemaAST.AST>();

  const walkKinds = (ast: SchemaAST.AST, path: ReadSetPath): void => {
    if (isClosedSet(ast)) return;

    const { records, others } = topMembers(ast);
    const kinds = kindKeys(records);

    for (const record of records) {
      for (const property of record.propertySignatures) {
        if (!kinds.has(property.name)) walk(property.type, `${path}.${String(property.name)}`);
      }

      for (const index of record.indexSignatures) walk(index.type, `${path}{}`);
    }

    for (const other of others) walk(other, path);
  };

  const walk = (ast: SchemaAST.AST, path: ReadSetPath): void => {
    const marks = (ast.encoding ?? []).map((link) => readMark(link.to));
    const tolerant = marks.find((mark) => mark?.tolerant === true);

    if (tolerant?.tolerant === true) {
      if (tolerant.inner !== undefined)
        walkKinds(tolerant.inner, `${path}${tolerant.items ? "[]" : ""}`);

      return;
    }

    if (marks.some((mark) => mark?.tolerant === false)) found.add(path);

    for (const link of ast.encoding ?? []) walk(link.to, path);

    if (isClosedSet(ast)) {
      found.add(path);

      return;
    }

    Match.value(ast).pipe(
      Match.tag("Union", (union) => {
        for (const member of union.types) walk(member, path);
      }),
      Match.tag("Objects", (objects) => {
        for (const property of objects.propertySignatures) {
          walk(property.type, `${path}.${String(property.name)}`);
        }

        for (const index of objects.indexSignatures) walk(index.type, `${path}{}`);
      }),
      Match.tag("Arrays", (arrays) => {
        for (const element of [...arrays.elements, ...arrays.rest]) walk(element, `${path}[]`);
      }),
      Match.tag("Suspend", (suspend) => {
        if (suspended.has(suspend)) return;

        suspended.add(suspend);
        walk(suspend.thunk(), path);
      }),
      Match.tag("Declaration", (declaration) => {
        for (const parameter of declaration.typeParameters) walk(parameter, path);
      }),
      Match.orElse(() => undefined),
    );
  };

  walk(schema.ast, "");

  return [...found].sort();
}

/** A declaration's mark saying it reads strictly, for a reader that refuses a word it does not know (`literalsReadingLegacy`), so a walk finds it. */
export const STRICT_READ_ANNOTATION = { [READ_MARK]: { tolerant: false } satisfies ReadMark };
