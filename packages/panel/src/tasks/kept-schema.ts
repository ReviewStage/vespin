import { Option, Schema, SchemaTransformation } from "effect";

export function keptList<Item extends Schema.Codec<unknown, unknown>>(item: Item) {
  const reads = Schema.decodeUnknownOption(item);

  return Schema.Array(Schema.Unknown).pipe(
    Schema.decodeTo(
      Schema.Array(item),
      SchemaTransformation.transform({
        decode: (entries) =>
          // SAFETY: an entry is kept only where it decoded as `item`, so it stands in `item`'s encoded form.
          entries.filter((entry) => Option.isSome(reads(entry))) as readonly Item["Encoded"][],
        encode: (entries) => entries,
      }),
    ),
  );
}

export function keptOne<Item extends Schema.Codec<unknown, unknown>>(item: Item) {
  const reads = Schema.decodeUnknownOption(item);

  return Schema.Unknown.pipe(
    Schema.decodeTo(
      Schema.UndefinedOr(item),
      SchemaTransformation.transform({
        decode: (entry) =>
          // SAFETY: the entry is kept only where it decoded as `item`, so it stands in `item`'s encoded form.
          (Option.isSome(reads(entry)) ? entry : undefined) as Item["Encoded"] | undefined,
        encode: (entry) => entry,
      }),
    ),
  );
}

export function keptRecord<Item extends Schema.Codec<unknown, unknown>>(item: Item) {
  const reads = Schema.decodeUnknownOption(item);

  return Schema.Record(Schema.String, Schema.Unknown).pipe(
    Schema.decodeTo(
      Schema.Record(Schema.String, item),
      SchemaTransformation.transform({
        decode: (entries) =>
          // SAFETY: an entry is kept only where it decoded as `item`, so it stands in `item`'s encoded form.
          Object.fromEntries(
            Object.entries(entries).filter(([, entry]) => Option.isSome(reads(entry))),
          ) as Schema.Record.Encoded<typeof Schema.String, Item>,
        encode: (entries) => entries,
      }),
    ),
  );
}
