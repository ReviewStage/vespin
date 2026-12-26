import {
  Array as Arr,
  Effect,
  Match,
  Option,
  Predicate,
  Schema,
  SchemaAST,
  SchemaGetter,
  SchemaTransformation,
} from "effect";

const READ_MARK = "vespin/read";

export type ReadMark =
  | {
      readonly tolerant: true;
      readonly inner: SchemaAST.AST | undefined;
      readonly items: boolean;
    }
  | { readonly tolerant: false };

const ITEM_KIND_MARK = "vespin/itemKind";

export type ReadSetPath = string;

export function readMark(ast: SchemaAST.AST): ReadMark | undefined {
  const mark = ast.annotations?.[READ_MARK];

  if (!Predicate.isObject(mark) || !Predicate.hasProperty(mark, "tolerant")) return undefined;

  // SAFETY: only this module writes the mark, and only as a `ReadMark`.
  return mark as ReadMark;
}

interface TopMembers {
  readonly records: ReadonlyArray<SchemaAST.Objects>;
  readonly others: ReadonlyArray<SchemaAST.AST>;
}

function tolerantEncoded<Encoded>(
  guard: (input: unknown) => input is Encoded,
  inner: SchemaAST.AST,
  items: boolean,
) {
  const mark: ReadMark = { tolerant: true, inner, items };

  return Schema.declare(guard).annotate({ [READ_MARK]: mark });
}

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

export function literalsOrNullReadingUnknown<const Values extends ReadonlyArray<string>>(
  values: Values,
) {
  const known: ReadonlySet<string | null> = new Set(values);
  const mark: ReadMark = { tolerant: true, inner: undefined, items: false };

  return Schema.declare(
    (input: unknown): input is Values[number] | null => input === null || Predicate.isString(input),
  )
    .annotate({ [READ_MARK]: mark })
    .pipe(
      Schema.decodeTo(
        Schema.NullOr(Schema.Literals(values)),
        SchemaTransformation.transform({
          decode: (word): Values[number] | null => (known.has(word) ? word : null),
          encode: (word): Values[number] | null => word,
        }),
      ),
    );
}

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

export function arrayReadingKnown<Type, Encoded>(item: Schema.Codec<Type, Encoded>) {
  const read = Schema.decodeUnknownOption(item);
  const write = Schema.encodeSync(item);

  return tolerantEncoded(
    (input: unknown): input is ReadonlyArray<Encoded> => Arr.isArray(input),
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

export function itemKind<S extends Schema.Top>(schema: S): S["Rebuild"] {
  return schema.annotate({ [ITEM_KIND_MARK]: true });
}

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

function wordsOf(ast: SchemaAST.AST): ReadonlyArray<unknown> {
  if (SchemaAST.isLiteral(ast)) return [ast.literal];

  if (SchemaAST.isEnum(ast)) return ast.enums.map(([, value]) => value);

  return SchemaAST.isUnion(ast) ? ast.types.flatMap(wordsOf) : [];
}

function isItemKind(property: SchemaAST.PropertySignature): boolean {
  return property.type.annotations?.[ITEM_KIND_MARK] === true;
}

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
    record.propertySignatures.filter(isItemKind).map((property) => property.name),
  );

  return new Set([
    ...marked,
    ...(first?.propertySignatures ?? []).map((property) => property.name).filter(tellsApart),
  ]);
}

export function strictReadSets(schema: Schema.Top): ReadonlyArray<ReadSetPath> {
  const found = new Set<ReadSetPath>();
  const suspended = { strict: new Set<SchemaAST.AST>(), tolerated: new Set<SchemaAST.AST>() };

  const walkKinds = (ast: SchemaAST.AST, path: ReadSetPath): void => {
    if (isClosedSet(ast)) return;

    const { records, others } = topMembers(ast);
    const kinds = kindKeys(records);

    for (const record of records) {
      for (const property of record.propertySignatures) {
        if (!kinds.has(property.name))
          walk(property.type, `${path}.${String(property.name)}`, true);
      }

      for (const index of record.indexSignatures) walk(index.type, `${path}{}`, true);
    }

    for (const other of others) walk(other, path, true);
  };

  const walk = (ast: SchemaAST.AST, path: ReadSetPath, tolerated: boolean): void => {
    const marks = (ast.encoding ?? []).map((link) => readMark(link.to));
    const tolerant = marks.find((mark) => mark?.tolerant === true);

    if (tolerant?.tolerant === true) {
      if (tolerant.inner !== undefined)
        walkKinds(tolerant.inner, `${path}${tolerant.items ? "[]" : ""}`);

      return;
    }

    if (marks.some((mark) => mark?.tolerant === false)) found.add(path);

    for (const link of ast.encoding ?? []) walk(link.to, path, tolerated);

    if (isClosedSet(ast)) {
      found.add(path);

      return;
    }

    Match.value(ast).pipe(
      Match.tag("Union", (union) => {
        for (const member of union.types) walk(member, path, tolerated);
      }),
      Match.tag("Objects", (objects) => {
        for (const property of objects.propertySignatures) {
          if (tolerated && isItemKind(property)) continue;
          walk(property.type, `${path}.${String(property.name)}`, tolerated);
        }

        for (const index of objects.indexSignatures) walk(index.type, `${path}{}`, tolerated);
      }),
      Match.tag("Arrays", (arrays) => {
        for (const element of [...arrays.elements, ...arrays.rest])
          walk(element, `${path}[]`, tolerated);
      }),
      Match.tag("Suspend", (suspend) => {
        const visited = tolerated ? suspended.tolerated : suspended.strict;

        if (visited.has(suspend)) return;

        visited.add(suspend);
        walk(suspend.thunk(), path, tolerated);
      }),
      Match.tag("Declaration", (declaration) => {
        for (const parameter of declaration.typeParameters) walk(parameter, path, tolerated);
      }),
      Match.orElse(() => undefined),
    );
  };

  walk(schema.ast, "", false);

  return [...found].sort();
}

export const STRICT_READ_ANNOTATION = { [READ_MARK]: { tolerant: false } satisfies ReadMark };

export function nullWhereAbsent<Item extends Schema.Top>(schema: Schema.NullOr<Item>) {
  return schema.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)));
}
