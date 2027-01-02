import { defineMeta } from "@orpc/contract";
import { openapi } from "@orpc/openapi";
import { HTTP_METHOD } from "@repo/wire";
import { Effect, Record as EffectRecord, Option, Schema, SchemaTransformation } from "effect";
import { ANY_PROCEDURE_REFUSALS, declaredProcedure, refuses } from "./contract/base.js";
import type { HOSTED_ERRORS } from "./contract/errors.js";
import { LIVE_POLL, sealedLiveQuerySchema } from "./live-wire.js";
import type { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

export const LIVE_MODE = { SNAPSHOT: "snapshot", CURSOR: "cursor", DELTA: "delta" } as const;

export type LiveMode = (typeof LIVE_MODE)[keyof typeof LIVE_MODE];

export const ORDER = { ASC: "asc", DESC: "desc" } as const;

type Order = (typeof ORDER)[keyof typeof ORDER];

export const LIVE_PARAM = {
  USER: "user",
  TEXT: "text",
  OPTIONAL_TEXT: "optionalText",
  SERVED: "served",
  ID: "id",
  OPTIONAL_ID: "optionalId",
} as const;

type LiveParam = (typeof LIVE_PARAM)[keyof typeof LIVE_PARAM];

const PARAM_FIELD = {
  [LIVE_PARAM.USER]: Schema.optionalKey(Schema.String),
  [LIVE_PARAM.TEXT]: Schema.String,
  [LIVE_PARAM.OPTIONAL_TEXT]: Schema.optionalKey(Schema.String),
  [LIVE_PARAM.ID]: Schema.String,
  [LIVE_PARAM.OPTIONAL_ID]: Schema.optionalKey(Schema.String),
} as const;

type AskedParam = Exclude<LiveParam, typeof LIVE_PARAM.SERVED>;

const MODE_FIELDS = {
  [LIVE_MODE.SNAPSHOT]: {
    [LIVE_POLL.QUERY]: Schema.optionalKey(Schema.Literal(LIVE_POLL.ON)),
    [LIVE_POLL.AFTER]: Schema.optionalKey(Schema.String),
    [LIVE_POLL.HOLD]: Schema.optionalKey(Schema.Literal(LIVE_POLL.UNHELD)),
  },
  [LIVE_MODE.CURSOR]: {
    [LIVE_POLL.QUERY]: Schema.optionalKey(Schema.Literal(LIVE_POLL.ON)),
    [LIVE_POLL.AFTER]: Schema.optionalKey(Schema.String),
    [LIVE_POLL.HOLD]: Schema.optionalKey(Schema.Literal(LIVE_POLL.UNHELD)),
    [LIVE_POLL.CURSOR]: Schema.optionalKey(Schema.String),
  },
  [LIVE_MODE.DELTA]: {
    [LIVE_POLL.QUERY]: Schema.optionalKey(Schema.Literal(LIVE_POLL.ON)),
    [LIVE_POLL.AFTER]: Schema.optionalKey(Schema.String),
    [LIVE_POLL.HOLD]: Schema.optionalKey(Schema.Literal(LIVE_POLL.UNHELD)),
    [LIVE_POLL.SYNC]: Schema.optionalKey(Schema.String),
    [LIVE_POLL.PAGE]: Schema.optionalKey(Schema.String),
  },
} as const;

type ModeAsked<Mode extends LiveMode> = {
  readonly [LIVE_POLL.HOLD]?: typeof LIVE_POLL.UNHELD;
} & (Mode extends typeof LIVE_MODE.CURSOR
  ? { readonly [LIVE_POLL.CURSOR]?: string }
  : Mode extends typeof LIVE_MODE.DELTA
    ? {
        readonly [LIVE_POLL.SYNC]?: string;
        readonly [LIVE_POLL.PAGE]?: string;
      }
    : unknown);

type HostedServicePath = (typeof HOSTED_SERVICE_PATH)[keyof typeof HOSTED_SERVICE_PATH];

type LiveRowSchema = Schema.Codec<unknown, unknown>;

type LiveOrderBy<Row extends LiveRowSchema> = readonly [keyof Row["Encoded"] & string, Order];

export interface LiveRows<Row extends LiveRowSchema, Optional extends boolean = false> {
  readonly row: Row;
  readonly key: keyof Row["Encoded"] & string;
  readonly order: readonly LiveOrderBy<Row>[];
  readonly optional?: Optional;
}

export interface AnyLiveRows {
  readonly row: LiveRowSchema;
  readonly key: string;
  readonly order: readonly (readonly [string, Order])[];
  readonly optional?: boolean;
}

type LiveParts = Readonly<Record<string, AnyLiveRows>>;

type LiveParams = Readonly<Record<string, LiveParam>>;

type PartField<Part extends AnyLiveRows, Field extends Schema.Constraint> = [
  NonNullable<Part["optional"]>,
] extends [true]
  ? Schema.optionalKey<Field>
  : Field;

type QueryFields<Params extends LiveParams> = Readonly<
  Partial<Record<keyof Params & string, Schema.Top>>
>;

type InputFields<
  Params extends LiveParams,
  Mode extends LiveMode,
  Query extends QueryFields<Params>,
> = {
  readonly [Key in keyof Params as Params[Key] extends AskedParam
    ? Key
    : never]: Key extends keyof Query
    ? Query[Key] & Schema.Top
    : (typeof PARAM_FIELD)[Params[Key] & AskedParam];
} & (typeof MODE_FIELDS)[Mode];

type AnswerFields<Parts extends LiveParts, Beside extends Schema.Struct.Fields> = {
  readonly url: Schema.String;
  readonly queries: Schema.Struct<{
    readonly [Part in keyof Parts]: PartField<Parts[Part], typeof sealedLiveQuerySchema>;
  }>;
} & Beside;

type RowsFields<Parts extends LiveParts> = {
  readonly [Part in keyof Parts]: PartField<Parts[Part], RowsReading<Parts[Part]["row"]>>;
};

type AnyRefusals = Pick<typeof HOSTED_ERRORS, (typeof ANY_PROCEDURE_REFUSALS)[number]>;

type IdParam = typeof LIVE_PARAM.ID | typeof LIVE_PARAM.OPTIONAL_ID;

type IdRefusals<Params extends LiveParams> = [Extract<Params[keyof Params], IdParam>] extends [
  never,
]
  ? Readonly<Record<never, never>>
  : Pick<typeof HOSTED_ERRORS, typeof HOSTED_API_ERROR.NOT_FOUND>;

interface LiveSearch {
  readonly query: string;
  readonly maxChars: number;
  readonly hits: string;
  readonly limit: number;
}

export interface LiveSearchRead extends LiveSearch {
  readonly param: LiveParam | undefined;
  readonly queryField: Schema.Constraint | undefined;
  readonly hitsField: Schema.Constraint | undefined;
}

interface LiveSearchSpec<Params extends LiveParams, Parts extends LiveParts> extends LiveSearch {
  readonly query: keyof Params & string;
  readonly hits: keyof Parts & string;
}

interface LiveReadSpec<
  Name extends string,
  Params extends LiveParams,
  Mode extends LiveMode,
  Parts extends LiveParts,
  Beside extends Schema.Struct.Fields,
  Refuses extends Partial<typeof HOSTED_ERRORS>,
  Query extends QueryFields<Params>,
> {
  readonly name: Name;
  readonly path: HostedServicePath;
  readonly params: Params;
  readonly query?: Query;
  readonly mode: Mode;
  readonly parts: Parts;
  readonly beside?: Beside;
  readonly refuses?: Refuses;
  readonly heldOn?: readonly (keyof Parts & string)[];
  readonly olderParts?: readonly (keyof Parts & string)[];
  readonly search?: LiveSearchSpec<Params, Parts>;
}

export interface LiveReadDeclaration<
  Name extends string = string,
  Params extends LiveParams = LiveParams,
  Mode extends LiveMode = LiveMode,
  Parts extends LiveParts = LiveParts,
  Beside extends Schema.Struct.Fields = Schema.Struct.Fields,
  Refuses extends Partial<typeof HOSTED_ERRORS> = Partial<typeof HOSTED_ERRORS>,
  Query extends QueryFields<Params> = QueryFields<Params>,
> {
  readonly name: Name;
  readonly path: HostedServicePath;
  readonly params: Params;
  readonly mode: Mode;
  readonly parts: Parts;
  readonly beside: Beside;
  readonly heldOn: readonly (keyof Parts & string)[] | undefined;
  readonly olderParts: readonly (keyof Parts & string)[] | undefined;
  readonly search: LiveSearchRead | undefined;
  readonly errors: AnyRefusals & IdRefusals<Params> & Refuses;
  readonly input: Schema.Struct<InputFields<Params, Mode, Query>>;
  readonly answer: Schema.Struct<AnswerFields<Parts, Beside>>;
  readonly rows: Schema.Struct<RowsFields<Parts>>;
}

export interface AnyLiveRead {
  readonly name: string;
  readonly path: HostedServicePath;
  readonly params: LiveParams;
  readonly mode: LiveMode;
  readonly parts: LiveParts;
  readonly beside: Schema.Struct.Fields;
  readonly heldOn: readonly string[] | undefined;
  readonly olderParts: readonly string[] | undefined;
  readonly search: LiveSearchRead | undefined;
  readonly errors: Partial<typeof HOSTED_ERRORS>;
  readonly input: Schema.Top;
  readonly answer: Schema.Codec<unknown, unknown>;
  readonly rows: Schema.Top;
}

export type LiveReadParams<Read extends AnyLiveRead> = Readonly<
  Record<keyof Read["params"] & string, string>
>;

type OptionalParam = typeof LIVE_PARAM.OPTIONAL_TEXT | typeof LIVE_PARAM.OPTIONAL_ID;

export type LiveReadAsked<Read extends AnyLiveRead> = ModeAsked<Read["mode"]> &
  Readonly<
    {
      [Key in keyof Read["params"] & string as Read["params"][Key] extends
        | typeof LIVE_PARAM.SERVED
        | OptionalParam
        ? never
        : Key]: string;
    } & {
      [Key in keyof Read["params"] & string as Read["params"][Key] extends OptionalParam
        ? Key
        : never]?: string;
    }
  >;

export type LiveReadAnswer<Read extends AnyLiveRead> = Read["answer"]["Type"];

export type LiveReadInput<Read extends AnyLiveRead> = Read["input"]["Type"];

export type LiveRowOf<Part extends AnyLiveRows> = Part["row"]["Type"];

function mapped<Key extends string, From, To>(
  record: Readonly<Record<Key, From>>,
  map: (value: From) => To,
): Record<Key, To> {
  return EffectRecord.map(record, (value) => map(value));
}

export function liveRows<Row extends LiveRowSchema, const Optional extends boolean = false>(
  rows: LiveRows<Row, Optional>,
): LiveRows<Row, Optional> {
  return rows;
}

function partField(rows: AnyLiveRows, field: Schema.Top): Schema.Top {
  return rows.optional === true ? Schema.optionalKey(field) : field;
}

function rowsReading<Row extends LiveRowSchema>(row: Row, limit?: number) {
  const decodeRow = Schema.decodeUnknownOption(row);
  const encodeRow = Schema.encodeUnknownOption(row);
  const carried = Schema.Array(Schema.Unknown);

  return (limit === undefined ? carried : carried.check(Schema.isMaxLength(limit))).pipe(
    Schema.decodeTo(
      Schema.toType(Schema.Array(row)),
      SchemaTransformation.transform({
        decode: (rows): readonly Row["Type"][] =>
          rows.flatMap((one) => Option.toArray(decodeRow(one))),
        encode: (rows): readonly unknown[] => rows.flatMap((one) => Option.toArray(encodeRow(one))),
      }),
    ),
  );
}

type RowsReading<Row extends LiveRowSchema> = ReturnType<typeof rowsReading<Row>>;

const ROWS_A_SLICE = 1_000;

export interface SlicedLiveRows<Rows> {
  readonly name: string;
  readonly decodeInSlices: (
    carried: Readonly<Record<string, readonly unknown[]>>,
  ) => Effect.Effect<Rows>;
}

export function liveRowsInSlices<const Parts extends LiveParts>(
  read: { readonly name: string; readonly parts: Parts },
  rowsASlice: number = ROWS_A_SLICE,
): SlicedLiveRows<Schema.Struct<RowsFields<Parts>>["Type"]> {
  const decoders = Object.entries<AnyLiveRows>(read.parts).map(
    ([part, rows]) => [part, Schema.decodeUnknownOption(rows.row), rows.optional === true] as const,
  );

  return {
    name: read.name,
    decodeInSlices: (carried) =>
      Effect.gen(function* () {
        const decoded: Record<string, unknown[]> = {};
        let count = 0;

        for (const [part, decodeRow, optional] of decoders) {
          if (optional && carried[part] === undefined) continue;
          const kept: unknown[] = [];

          for (const row of carried[part] ?? []) {
            if (count > 0 && count % rowsASlice === 0) yield* Effect.yieldNow;
            count += 1;
            const one = decodeRow(row);

            if (Option.isSome(one)) kept.push(one.value);
          }

          decoded[part] = kept;
        }

        // SAFETY: every part is decoded above under its own row, as `rowsReading` decodes it.
        return decoded as Schema.Struct<RowsFields<Parts>>["Type"];
      }),
  };
}

export function liveRead<
  const Name extends string,
  const Params extends LiveParams,
  const Mode extends LiveMode,
  const Parts extends LiveParts,
  const Beside extends Schema.Struct.Fields = Readonly<Record<never, never>>,
  const Refuses extends Partial<typeof HOSTED_ERRORS> = Readonly<Record<never, never>>,
  const Query extends QueryFields<Params> = Readonly<Record<never, never>>,
>(
  spec: LiveReadSpec<Name, Params, Mode, Parts, Beside, Refuses, Query>,
): LiveReadDeclaration<Name, Params, Mode, Parts, Beside, Refuses, Query> {
  for (const [part, rows] of Object.entries<AnyLiveRows>(spec.parts)) {
    if (rows.order.length === 0)
      throw new Error(`the live read ${spec.name}'s ${part} names no order`);
  }

  if (spec.mode === LIVE_MODE.CURSOR && spec.heldOn !== undefined)
    throw new Error(`the live read ${spec.name} follows a cursor, so it is held on every part`);
  // SAFETY: an absent `beside` is the empty record its default names.
  const beside = (spec.beside ?? {}) as Beside;
  // SAFETY: an absent `refuses` is the empty record its default names.
  const own = (spec.refuses ?? {}) as Refuses;
  const search: LiveSearch | undefined = spec.search;

  const query: Readonly<Record<string, Schema.Top | undefined>> = spec.query ?? {};

  const askedField = (key: string, param: AskedParam): Schema.Top =>
    query[key] ??
    (search?.query === key
      ? Schema.String.check(Schema.isMaxLength(search.maxChars))
      : PARAM_FIELD[param]);

  const namesId = Object.values<LiveParam>(spec.params).some(
    (param) => param === LIVE_PARAM.ID || param === LIVE_PARAM.OPTIONAL_ID,
  );

  // SAFETY: not found is declared exactly where a param names an id, as `IdRefusals` reads the params.
  const idRefusals = (namesId ? refuses(HOSTED_API_ERROR.NOT_FOUND) : {}) as IdRefusals<Params>;

  const params = Object.fromEntries(
    Object.entries<LiveParam>(spec.params).flatMap(([key, param]) =>
      param === LIVE_PARAM.SERVED ? [] : [[key, askedField(key, param)]],
    ),
  );

  const inputFields: Schema.Struct.Fields = { ...params, ...MODE_FIELDS[spec.mode] };

  const rowsFields: Schema.Struct.Fields = Object.fromEntries(
    Object.entries<AnyLiveRows>(spec.parts).map(([part, rows]) => [
      part,
      partField(rows, rowsReading(rows.row, search?.hits === part ? search.limit : undefined)),
    ]),
  );

  const searchRead: LiveSearchRead | undefined =
    search === undefined
      ? undefined
      : {
          ...search,
          param: spec.params[search.query],
          queryField: inputFields[search.query],
          hitsField: rowsFields[search.hits],
        };

  // SAFETY: each part's field is its query as `partField` builds it, which `AnswerFields` names.
  const queries = mapped<string, AnyLiveRows, Schema.Top>(spec.parts, (rows) =>
    partField(rows, sealedLiveQuerySchema),
  ) as { readonly [Part in keyof Parts]: PartField<Parts[Part], typeof sealedLiveQuerySchema> };

  return {
    name: spec.name,
    path: spec.path,
    params: spec.params,
    mode: spec.mode,
    parts: spec.parts,
    beside,
    heldOn: spec.heldOn,
    olderParts: spec.olderParts,
    search: searchRead,
    errors: { ...refuses(...ANY_PROCEDURE_REFUSALS), ...idRefusals, ...own },
    // SAFETY: the fields are those `InputFields`, `AnswerFields`, and `RowsFields` name, built from the same records.
    input: Schema.Struct(inputFields) as Schema.Struct<InputFields<Params, Mode, Query>>,
    answer: Schema.Struct({
      url: Schema.String,
      queries: Schema.Struct(queries),
      ...beside,
    }),
    // SAFETY: the fields are those `RowsFields` names, one per declared part.
    rows: Schema.Struct(rowsFields).annotate({ title: spec.name }) as Schema.Struct<
      RowsFields<Parts>
    >,
  };
}

const [liveRowsMeta, getLiveRows] = defineMeta(
  "liveRows",
  (incoming: LiveParts, _current: LiveParts | undefined) => incoming,
);

export { getLiveRows };

const [liveModeMeta, getLiveMode] = defineMeta(
  "liveMode",
  (incoming: LiveMode, _current: LiveMode | undefined) => incoming,
);

export { getLiveMode };

const [liveSearchMeta, getLiveSearch] = defineMeta(
  "liveSearch",
  (incoming: LiveSearchRead | undefined, _current: LiveSearchRead | undefined) => incoming,
);

export { getLiveSearch };

export function liveProcedure<Read extends AnyLiveRead>(read: Read) {
  return declaredProcedure
    .errors(
      // SAFETY: the read's errors are the refusal map `liveRead` built for this read.
      read.errors as Read["errors"],
    )
    .meta(openapi({ method: HTTP_METHOD.GET, path: read.path }))
    .meta(liveRowsMeta(read.parts))
    .meta(liveModeMeta(read.mode))
    .meta(liveSearchMeta(read.search))
    .input(
      // SAFETY: a query's fields decode with no services, so it is the codec from its `Encoded` to its `Type`.
      read.input as Schema.Codec<Read["input"]["Type"], Read["input"]["Encoded"]>,
    )
    .output(
      // SAFETY: an answer's fields decode with no services, so its flip is the codec from its `Type` to its `Encoded`.
      Schema.flip(read.answer) as Schema.Codec<Read["answer"]["Encoded"], Read["answer"]["Type"]>,
    );
}

type OrderedField = string | number | null;

function comparedBy(
  a: OrderedField | undefined,
  b: OrderedField | undefined,
  order: Order,
): number {
  if (a === b) return 0;
  const before = order === ORDER.ASC ? -1 : 1;

  if (a === null) return -before;

  if (b === null) return before;

  // SAFETY: a row's ordered fields are text or numbers, which compare as Postgres's C collation does.
  return (a as string) < (b as string) ? before : -before;
}

export function orderedLiveParts<const Parts extends LiveParts>(
  read: { readonly parts: Parts },
  rows: { readonly [Part in keyof Parts]: readonly LiveRowOf<Parts[Part]>[] },
): { readonly [Part in keyof Parts]: readonly LiveRowOf<Parts[Part]>[] } {
  // SAFETY: every part of the read is ordered under its own name, and no other.
  return Object.fromEntries(
    Object.entries(read.parts).map(([part, declared]) => [
      part,
      orderedLiveRows(declared, rows[part] ?? []),
    ]),
  ) as { readonly [Part in keyof Parts]: readonly LiveRowOf<Parts[Part]>[] };
}

export function orderedLiveRows<Part extends AnyLiveRows>(
  part: Part,
  rows: readonly LiveRowOf<Part>[],
): readonly LiveRowOf<Part>[] {
  return rows.toSorted((a, b) => {
    // SAFETY: a part's row is a struct, whose ordered fields its declaration names, each text, a number, or null.
    const left = a as Readonly<Record<string, OrderedField>>;
    // SAFETY: as above.
    const right = b as Readonly<Record<string, OrderedField>>;

    for (const [field, order] of part.order) {
      const compared = comparedBy(left[field], right[field], order);

      if (compared !== 0) return compared;
    }

    return 0;
  });
}
