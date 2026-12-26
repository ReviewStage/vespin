import { Schema } from "effect";
import type { AnyLiveRead } from "../../packages/features/src/live-read.js";
import type { WireRecord } from "../../packages/wire/src/index.js";

export function checked(
  read: AnyLiveRead,
  body: string,
  written: Readonly<Record<string, number>>,
) {
  // SAFETY: an answer's decode holds each part's rows as an array, which the read's own answer schema confirms.
  const back = Schema.decodeUnknownSync(read.answer)(JSON.parse(body)) as {
    readonly queries: Readonly<Record<string, { readonly rows?: readonly WireRecord[] }>>;
  };

  const carried = Object.fromEntries(
    Object.entries(back.queries).map(([part, query]) => [part, query.rows ?? []]),
  );

  // SAFETY: a read's rows decode holds each part as an array of its rows, which its own rows schema confirms.
  const rows = Schema.decodeUnknownSync(read.rows as Schema.Codec<unknown, unknown>)(
    carried,
  ) as Readonly<Record<string, readonly unknown[]>>;

  for (const [part, count] of Object.entries(written)) {
    if ((rows[part]?.length ?? 0) !== count) {
      throw new Error(`${read.name}'s ${part} lost rows: ${rows[part]?.length}/${count}`);
    }
  }
}
