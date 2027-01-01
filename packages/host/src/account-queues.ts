import { Option, Schema } from "effect";
import type { SqlStatement } from "./account-sql.js";
import type { SqlitePrimitives, SqliteRow } from "./kept-sqlite.js";
import { metaIn } from "./local-tables.js";
import { OTHER_DATABASE } from "./other-database.js";

const COUNT_KEY = { OPENS: "handoverOpens", SEEN: "handoverSeen" } as const;

const NEVER_SEEN = -1;

const outboxRowSchema = Schema.Struct({
  name: Schema.String,
  idempotency_key: Schema.String,
  input: Schema.String,
  kept_at: Schema.NullOr(Schema.Number),
  trace_parent: Schema.optional(Schema.NullOr(Schema.String)),
  baggage: Schema.optional(Schema.NullOr(Schema.String)),
});

const refusedRowSchema = Schema.Struct({ entry: Schema.String });

const draftRowSchema = Schema.Struct({ task: Schema.String, draft: Schema.String });

export interface OpenCounts {
  readonly opens: number;
  readonly seen: number;
}

export interface QueuesLeft {
  readonly outbox: readonly (typeof outboxRowSchema.Type)[];
  readonly refused: readonly (typeof refusedRowSchema.Type)[];
  readonly drafts: readonly (typeof draftRowSchema.Type)[];
  readonly counts: OpenCounts;
}

export const HANDOVER = { NONE: "none", REPLACED: "replaced", JOINED: "joined" } as const;

export type Handover = (typeof HANDOVER)[keyof typeof HANDOVER];

export function handoverOf(own: OpenCounts, other: OpenCounts): Handover {
  const usedSinceSeen = other.opens !== own.seen;

  if (!usedSinceSeen) return HANDOVER.NONE;
  const hasTakenOwn = other.seen === own.opens;

  return hasTakenOwn ? HANDOVER.REPLACED : HANDOVER.JOINED;
}

export function countsOnceOpened(own: OpenCounts, other: OpenCounts | undefined): OpenCounts {
  return { opens: own.opens + 1, seen: other?.opens ?? own.seen };
}

export function countsIn(meta: ReadonlyMap<string, string>): OpenCounts {
  return {
    opens: Number(meta.get(COUNT_KEY.OPENS) ?? 0),
    seen: Number(meta.get(COUNT_KEY.SEEN) ?? NEVER_SEEN),
  };
}

export function countRecords({ opens, seen }: OpenCounts) {
  return [
    { key: COUNT_KEY.OPENS, value: String(opens) },
    { key: COUNT_KEY.SEEN, value: String(seen) },
  ];
}

export const COUNT_KEYS: readonly string[] = Object.values(COUNT_KEY);

const columnsIn = (database: string) => `SELECT tables.name AS name, columns.name AS "column"
FROM ${database}.sqlite_master AS tables, pragma_table_info(tables.name, '${database}') AS columns
WHERE tables.type = 'table'`;

export const OTHER_COLUMNS = columnsIn(OTHER_DATABASE);

export const OWN_COLUMNS = columnsIn("main");

const decodeColumns = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ name: Schema.String, column: Schema.String })),
);

export type TableColumns = ReadonlyMap<string, ReadonlySet<string>>;

export function columnsByTable(rows: readonly unknown[]): TableColumns {
  const columns = new Map<string, Set<string>>();

  for (const { name, column } of decodeColumns(rows)) {
    columns.set(name, (columns.get(name) ?? new Set()).add(column));
  }

  return columns;
}

const QUEUE_READS = [
  {
    table: "outbox",
    columns: ["name", "idempotency_key", "input", "kept_at", "trace_parent", "baggage"],
    order: " ORDER BY seq",
  },
  { table: "refused", columns: ["entry"], order: " ORDER BY seq" },
  { table: "draft", columns: ["task", "draft"], order: "" },
  { table: "meta", columns: ["key", "value"], order: "" },
] as const;

const NO_ROWS = "SELECT 1 WHERE 0";

export function queueReads(database: string, there?: TableColumns): readonly string[] {
  return QUEUE_READS.map(({ table, columns, order }) => {
    if (there === undefined)
      return `SELECT ${columns.join(", ")} FROM ${database}.${table}${order}`;
    const kept = there.get(table);

    if (kept === undefined) return NO_ROWS;
    const named = columns.map((column) => (kept.has(column) ? column : `NULL AS ${column}`));

    return `SELECT ${named.join(", ")} FROM ${database}.${table}${order}`;
  });
}

export async function queueRowsIn(
  all: SqlitePrimitives["all"],
): Promise<readonly (readonly SqliteRow[])[]> {
  const columns = columnsByTable(await all(OTHER_COLUMNS, []));
  const answers: (readonly SqliteRow[])[] = [];

  for (const sql of queueReads(OTHER_DATABASE, columns)) answers.push(await all(sql, []));

  return answers;
}

const decodeOutboxRow = Schema.decodeUnknownOption(outboxRowSchema);
const decodeRefusedRow = Schema.decodeUnknownOption(refusedRowSchema);
const decodeDraftRow = Schema.decodeUnknownOption(draftRowSchema);

export function queuesOf(answers: readonly (readonly unknown[])[]): QueuesLeft {
  const [outbox = [], refused = [], drafts = [], meta = []] = answers;

  return {
    outbox: outbox.flatMap((row) => Option.toArray(decodeOutboxRow(row))),
    refused: refused.flatMap((row) => Option.toArray(decodeRefusedRow(row))),
    drafts: drafts.flatMap((row) => Option.toArray(decodeDraftRow(row))),
    counts: countsIn(metaIn(meta)),
  };
}

const QUEUES_CLEARED: readonly SqlStatement[] = [
  { sql: "DELETE FROM main.outbox" },
  { sql: "DELETE FROM main.refused" },
  { sql: "DELETE FROM main.draft" },
];

export function queueStatements(
  { outbox, refused, drafts }: Omit<QueuesLeft, "counts">,
  handover: Handover,
): readonly SqlStatement[] {
  if (handover === HANDOVER.NONE) return [];

  return [
    ...(handover === HANDOVER.REPLACED ? QUEUES_CLEARED : []),
    ...outbox.map(({ name, idempotency_key, input, kept_at, trace_parent, baggage }) => ({
      sql: "INSERT OR IGNORE INTO main.outbox (name, idempotency_key, input, kept_at, trace_parent, baggage) VALUES (?, ?, ?, ?, ?, ?)",
      params: [name, idempotency_key, input, kept_at, trace_parent ?? null, baggage ?? null],
    })),
    ...refused.map(({ entry }) => ({
      sql: "INSERT INTO main.refused (entry) SELECT value FROM json_each(json_array(?)) WHERE value NOT IN (SELECT entry FROM main.refused)",
      params: [entry],
    })),
    ...drafts.map(({ task, draft }) => ({
      sql: "INSERT OR IGNORE INTO main.draft (task, draft) VALUES (?, ?)",
      params: [task, draft],
    })),
  ];
}

function countStatements(counts: OpenCounts): readonly SqlStatement[] {
  return countRecords(counts).map(({ key, value }) => ({
    sql: "INSERT OR REPLACE INTO main.meta (key, value) VALUES (?, ?)",
    params: [key, value],
  }));
}

export function handoverStatements(
  own: OpenCounts,
  other: QueuesLeft | undefined,
): readonly SqlStatement[] {
  return [
    ...(other === undefined ? [] : queueStatements(other, handoverOf(own, other.counts))),
    ...countStatements(countsOnceOpened(own, other?.counts)),
  ];
}
