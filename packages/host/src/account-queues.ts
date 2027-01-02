import { tasksEditParamsSchema } from "@repo/features/tasks-view";
import { Option, Schema } from "effect";
import type { SqlStatement } from "./account-sql.js";
import { descriptionDraftSchema, waitingOver } from "./description-drafts.js";
import { waitingDraftOf } from "./description-writes.js";
import type { SqlitePrimitives, SqliteRow } from "./kept-sqlite.js";
import { metaIn } from "./local-tables.js";
import { OTHER_DATABASE } from "./other-database.js";

const COUNT_KEY = { OPENS: "handoverOpens", SEEN: "handoverSeen" } as const;

const NEVER_SEEN = -1;

const outboxRowSchema = Schema.Struct({
  name: Schema.Literal("tasks.editDescription"),
  input: Schema.fromJsonString(tasksEditParamsSchema),
});

const draftRowSchema = Schema.Struct({ task: Schema.String, draft: Schema.String });

export interface OpenCounts {
  readonly opens: number;
  readonly seen: number;
}

export interface QueuesLeft {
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

const OUTBOX_TABLE = "outbox";

const QUEUE_READS = [
  { table: OUTBOX_TABLE, columns: ["name", "input"], order: " ORDER BY seq" },
  { table: "draft", columns: ["task", "draft"], order: "" },
  { table: "meta", columns: ["key", "value"], order: "" },
] as const;

const NO_ROWS = "SELECT 1 WHERE 0";

export function queueReads(database: string, there: TableColumns): readonly string[] {
  return QUEUE_READS.map(({ table, columns, order }) => {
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
const decodeDraftRow = Schema.decodeUnknownOption(draftRowSchema);

const decodeKeptDraft = Schema.decodeUnknownOption(Schema.fromJsonString(descriptionDraftSchema));

function draftsWithEdits(
  drafts: QueuesLeft["drafts"],
  outbox: readonly unknown[],
): QueuesLeft["drafts"] {
  const kept = new Map(drafts.map(({ task, draft }) => [task, draft]));

  for (const row of outbox) {
    const edit = decodeOutboxRow(row);

    if (Option.isNone(edit)) continue;
    const { taskId } = edit.value.input;
    const earlier = Option.getOrUndefined(decodeKeptDraft(kept.get(taskId)));
    kept.set(taskId, JSON.stringify(waitingOver(earlier, waitingDraftOf(edit.value.input))));
  }

  return [...kept].map(([task, draft]) => ({ task, draft }));
}

export function queuesOf(answers: readonly (readonly unknown[])[]): QueuesLeft {
  const [outbox = [], drafts = [], meta = []] = answers;

  return {
    drafts: draftsWithEdits(
      drafts.flatMap((row) => Option.toArray(decodeDraftRow(row))),
      outbox,
    ),
    counts: countsIn(metaIn(meta)),
  };
}

export function outboxDropped(
  { drafts }: Pick<QueuesLeft, "drafts">,
  columns: TableColumns,
): readonly SqlStatement[] {
  if (!columns.has(OUTBOX_TABLE)) return [];

  return [
    ...drafts.map(({ task, draft }) => ({
      sql: "INSERT OR REPLACE INTO main.draft (task, draft) VALUES (?, ?)",
      params: [task, draft],
    })),
    { sql: "DROP TABLE main.outbox" },
  ];
}

export function queueStatements(
  { drafts }: Pick<QueuesLeft, "drafts">,
  handover: Handover,
): readonly SqlStatement[] {
  if (handover === HANDOVER.NONE) return [];

  return [
    ...(handover === HANDOVER.REPLACED ? [{ sql: "DELETE FROM main.draft" }] : []),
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
