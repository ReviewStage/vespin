export interface WritesBook<Refusal, Value> {
  readonly sent: ReadonlyMap<string, number>;
  readonly pending: ReadonlyMap<string, Value>;
  readonly refusals: ReadonlyMap<string, Refusal>;
}

export interface WriteSent<Refusal, Value> {
  readonly book: WritesBook<Refusal, Value>;
  readonly write: number;
}

export const NO_WRITES: WritesBook<never, never> = {
  sent: new Map<string, number>(),
  pending: new Map<string, never>(),
  refusals: new Map<string, never>(),
};

function withoutRow<Held>(held: ReadonlyMap<string, Held>, row: string): ReadonlyMap<string, Held> {
  if (!held.has(row)) return held;
  const kept = new Map(held);
  kept.delete(row);

  return kept;
}

export function writeSent<Refusal, Value>(
  book: WritesBook<Refusal, Value>,
  row: string,
  value: Value,
): WriteSent<Refusal, Value> {
  const write = (book.sent.get(row) ?? 0) + 1;

  return {
    book: {
      sent: new Map(book.sent).set(row, write),
      pending: new Map(book.pending).set(row, value),
      refusals: withoutRow(book.refusals, row),
    },
    write,
  };
}

export function newestValue<Value>(
  book: WritesBook<unknown, Value>,
  row: string,
  drawn: Value,
): Value {
  const value = book.pending.get(row);

  return value === undefined ? drawn : value;
}

export function takesRowBack<Refusal, Value>(
  book: WritesBook<Refusal, Value>,
  row: string,
  write: number,
  said: Refusal | undefined,
): boolean {
  return said !== undefined && write === book.sent.get(row);
}

export function writeSettled<Refusal, Value>(
  book: WritesBook<Refusal, Value>,
  row: string,
  write: number,
  said: Refusal | undefined,
): WritesBook<Refusal, Value> {
  if (write !== book.sent.get(row)) return book;

  return {
    sent: book.sent,
    pending: withoutRow(book.pending, row),
    refusals: said === undefined ? book.refusals : new Map(book.refusals).set(row, said),
  };
}
