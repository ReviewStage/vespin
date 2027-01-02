import { queueRowsIn } from "./account-queues.js";
import {
  HELD_READ_LEFT,
  HELD_READ_OVER_ROOM_GONE,
  type HeldSwept,
  heldSweptOf,
} from "./held-read-sweep.js";
import type { SqlitePrimitives, SqliteRow, SqliteValue } from "./kept-sqlite.js";
import type { KeptReadNow } from "./local-database.js";
import { ATTACHED, DETACHED } from "./other-database.js";

export interface SqlStatement {
  readonly sql: string;
  readonly params?: readonly SqliteValue[];
}

export interface AccountSql {
  readonly all: (
    sql: string,
    params?: readonly SqliteValue[],
    other?: string,
  ) => Promise<readonly SqliteRow[]>;
  readonly queueRows: (other: string) => Promise<readonly (readonly SqliteRow[])[]>;
  readonly batch: (statements: readonly SqlStatement[], other?: string) => Promise<void>;
  readonly heldReadsSwept: (within: number) => Promise<HeldSwept>;
  readonly readNow?: KeptReadNow | undefined;
}

export type Holding = <A>(step: (primitives: SqlitePrimitives) => Promise<A>) => Promise<A>;

export function inOneTurn(primitives: SqlitePrimitives): Holding {
  let queue: Promise<unknown> = Promise.resolve();

  return (step) => {
    const turn = () => step(primitives);
    const next = queue.then(turn, turn);
    queue = next.catch(() => undefined);

    return next;
  };
}

async function besideOther<A>(
  primitives: SqlitePrimitives,
  other: string | undefined,
  step: () => Promise<A>,
): Promise<A> {
  if (other === undefined) return step();
  await primitives.run(ATTACHED, [other]);

  try {
    return await step();
  } finally {
    await primitives.exec(DETACHED);
  }
}

export async function inOneTransaction(
  held: SqlitePrimitives,
  step: () => Promise<void>,
): Promise<void> {
  await held.exec("BEGIN IMMEDIATE");

  try {
    await step();
    await held.exec("COMMIT");
  } catch (cause) {
    await held.exec("ROLLBACK").catch(() => undefined);
    throw cause;
  }
}

export async function ranEach(
  held: SqlitePrimitives,
  statements: readonly SqlStatement[],
): Promise<void> {
  for (const { sql, params } of statements) {
    await (params === undefined ? held.exec(sql) : held.run(sql, params));
  }
}

async function heldReadsSweptIn(held: SqlitePrimitives, within: number): Promise<HeldSwept> {
  const started = performance.now();
  const gone = await held.all(HELD_READ_OVER_ROOM_GONE, [within]);
  const milliseconds = performance.now() - started;

  return heldSweptOf(gone, await held.all(HELD_READ_LEFT, []), milliseconds);
}

export function accountSqlOver(holding: Holding): AccountSql {
  return {
    all: (sql, params = [], other) =>
      holding((held) => besideOther(held, other, () => held.all(sql, params))),
    queueRows: (other) => holding((held) => besideOther(held, other, () => queueRowsIn(held.all))),
    batch: (statements, other) =>
      holding((held) =>
        besideOther(held, other, () => inOneTransaction(held, () => ranEach(held, statements))),
      ),
    heldReadsSwept: (within) => holding((held) => heldReadsSweptIn(held, within)),
  };
}
