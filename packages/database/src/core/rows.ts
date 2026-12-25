import type { SelectResultFields } from "drizzle-orm/query-builders/select.types";
import { Cause, Effect, type Option, Schema } from "effect";

type Scalar = string | number | bigint | boolean | null | undefined | Date | Uint8Array;

type StructuredColumn<Row> = {
  [Column in keyof Row]-?: [Row[Column]] extends [Scalar] ? never : Column;
}[keyof Row];

type Decoders = { readonly [column: string]: Schema.Codec<unknown, unknown> };

type DecodedRow<Row, Decode> = {
  readonly [Column in keyof Row]: Column extends keyof Decode
    ? Decode[Column] extends Schema.Constraint
      ? Decode[Column]["Type"]
      : never
    : Row[Column];
};

export type SelectedRow<Columns, Decode = Record<never, never>> = DecodedRow<
  SelectResultFields<Columns>,
  Decode
>;

type Undecoded<Row, Decode> = Exclude<StructuredColumn<Row>, keyof Decode>;

type Unselected<Row, Decode> = Exclude<keyof Decode, keyof Row>;

type EveryStructuredColumnDecoded<Row, Decode, Find> = [
  Undecoded<Row, Decode> | Unselected<Row, Decode>,
] extends [never]
  ? Find
  : {
      readonly undecodedColumns: Undecoded<Row, Decode>;
      readonly unselectedColumns: Unselected<Row, Decode>;
    };

interface RowQuery<Request extends Schema.Constraint, Row, Decode, E, R> {
  readonly Request: Request;
  readonly decode?: Decode;
  readonly execute: (request: Request["Encoded"]) => Effect.Effect<ReadonlyArray<Row>, E, R>;
}

export type RowOf<Find extends (request: never) => Effect.Effect<unknown, unknown, unknown>> =
  Effect.Success<ReturnType<Find>> extends infer Found
    ? Found extends ReadonlyArray<infer Row>
      ? Row
      : Found extends Option.Option<infer Row>
        ? Row
        : Found
    : never;

function rowDecoder<Row, Decode extends Decoders>(decode: Decode | undefined) {
  const decodeColumns = Schema.decodeUnknownEffect(Schema.Struct(decode ?? {}));

  return (row: Row): Effect.Effect<DecodedRow<Row, Decode>, Schema.SchemaError> =>
    Effect.map(
      decodeColumns(row),
      (columns) =>
        // SAFETY: `columns` holds each decoder's output, and every other column keeps Drizzle's type.
        ({ ...row, ...columns }) as DecodedRow<Row, Decode>,
    );
}

export function findRows<
  Request extends Schema.Constraint,
  Row,
  E,
  R,
  Decode extends Decoders = Record<never, never>,
>(
  query: RowQuery<Request, Row, Decode, E, R>,
): EveryStructuredColumnDecoded<
  Row,
  Decode,
  (
    request: Request["Type"],
  ) => Effect.Effect<
    DecodedRow<Row, Decode>[],
    E | Schema.SchemaError,
    R | Request["EncodingServices"]
  >
>;
export function findRows<
  Request extends Schema.Constraint,
  Row,
  E,
  R,
  Decode extends Decoders = Record<never, never>,
>(query: RowQuery<Request, Row, Decode, E, R>) {
  const encodeRequest = Schema.encodeEffect(query.Request);
  const decodeRow = rowDecoder<Row, Decode>(query.decode);

  return (request: Request["Type"]) =>
    encodeRequest(request).pipe(
      Effect.flatMap(query.execute),
      Effect.flatMap((rows) => Effect.forEach(rows, decodeRow)),
    );
}

export function findRowOption<
  Request extends Schema.Constraint,
  Row,
  E,
  R,
  Decode extends Decoders = Record<never, never>,
>(
  query: RowQuery<Request, Row, Decode, E, R>,
): EveryStructuredColumnDecoded<
  Row,
  Decode,
  (
    request: Request["Type"],
  ) => Effect.Effect<
    Option.Option<DecodedRow<Row, Decode>>,
    E | Schema.SchemaError,
    R | Request["EncodingServices"]
  >
>;
export function findRowOption<
  Request extends Schema.Constraint,
  Row,
  E,
  R,
  Decode extends Decoders = Record<never, never>,
>(query: RowQuery<Request, Row, Decode, E, R>) {
  const encodeRequest = Schema.encodeEffect(query.Request);
  const decodeRow = rowDecoder<Row, Decode>(query.decode);

  return (request: Request["Type"]) =>
    encodeRequest(request).pipe(
      Effect.flatMap(query.execute),
      Effect.flatMap(([row]) =>
        row === undefined ? Effect.succeedNone : Effect.asSome(decodeRow(row)),
      ),
    );
}

export function findRow<
  Request extends Schema.Constraint,
  Row,
  E,
  R,
  Decode extends Decoders = Record<never, never>,
>(
  query: RowQuery<Request, Row, Decode, E, R>,
): EveryStructuredColumnDecoded<
  Row,
  Decode,
  (
    request: Request["Type"],
  ) => Effect.Effect<
    DecodedRow<Row, Decode>,
    E | Schema.SchemaError | Cause.NoSuchElementError,
    R | Request["EncodingServices"]
  >
>;
export function findRow<
  Request extends Schema.Constraint,
  Row,
  E,
  R,
  Decode extends Decoders = Record<never, never>,
>(query: RowQuery<Request, Row, Decode, E, R>) {
  const encodeRequest = Schema.encodeEffect(query.Request);
  const decodeRow = rowDecoder<Row, Decode>(query.decode);

  return (request: Request["Type"]) =>
    encodeRequest(request).pipe(
      Effect.flatMap(query.execute),
      Effect.flatMap(
        ([row]): Effect.Effect<
          DecodedRow<Row, Decode>,
          Schema.SchemaError | Cause.NoSuchElementError
        > => (row === undefined ? Effect.fail(new Cause.NoSuchElementError()) : decodeRow(row)),
      ),
    );
}
