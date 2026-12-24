import { type Declared, type Folder, Migrations } from "./folders.ts";
import {
  type AddedConstraint,
  CONSTRAINT,
  hasWords,
  OPERATION,
  type Operation,
  operationsInBlock,
  operationsOf,
} from "./operations.ts";
import { readStatements, type Statement, TOKEN, type Token } from "./tokens.ts";

export const RULE = {
  INDEX: "index-in-transaction",
  CONSTRAINT: "constraint-without-not-valid",
  NOT_NULL: "set-not-null-unproven",
  TYPE: "column-type-rewrite",
  DEFAULT: "volatile-default",
  ONLINE_ONLY: "online-only-statement",
  DROP: "drop-still-declared",
  NEVER: "cluster-or-vacuum-full",
  IDEMPOTENT: "online-not-idempotent",
  MIXED: "online-lock-with-backfill",
  HEADER: "online-header-malformed",
  MARKER: "marker-malformed",
} as const;

type Rule = (typeof RULE)[keyof typeof RULE];

export interface Finding {
  readonly folder: string;
  readonly line: number;
  readonly rule: Rule;
  readonly message: string;
}

interface Broken {
  readonly rule: Rule;
  readonly message: string;
}

const UNALLOWABLE: ReadonlySet<string> = new Set([RULE.NEVER, RULE.HEADER, RULE.MARKER]);

const ALLOWABLE: ReadonlySet<string> = new Set(
  Object.values(RULE).filter((rule) => !UNALLOWABLE.has(rule)),
);

const MARKER = /^--\s*vespin:migration-safety\b\s*(.*)$/;
const ALLOW = /^allow\s+([\w-]+)\s+\S/;

const VARCHAR = /^(?:varchar|character varying)(?:\s*\(\s*(\d+)\s*\))?$/;

function keepsBytes(from: string | undefined, to: string): boolean {
  if (from === undefined) return false;
  const old = from === "text" ? Number.POSITIVE_INFINITY : varcharLength(from);
  const next = to === "text" ? Number.POSITIVE_INFINITY : varcharLength(to);

  return old !== undefined && next !== undefined && next >= old;
}

function varcharLength(type: string): number | undefined {
  const found = VARCHAR.exec(type);

  if (found === null) return undefined;

  return found[1] === undefined ? Number.POSITIVE_INFINITY : Number(found[1]);
}

class Tables {
  readonly #before = new Map<string, string | undefined>();
  readonly #declared: () => Declared;

  constructor(declared: () => Declared) {
    this.#declared = declared;
  }

  apply(operation: Operation): void {
    if (operation.kind === OPERATION.CREATE_TABLE) {
      const stood = operation.guarded && this.#declared().tables.has(operation.table);

      if (!stood) this.#before.set(operation.table, undefined);
    }

    if (operation.kind === OPERATION.RENAME_TABLE) {
      this.#before.set(operation.to, this.nameBefore(operation.table));
      this.#before.delete(operation.table);
    }
  }

  nameBefore(table: string): string | undefined {
    return this.#before.has(table) ? this.#before.get(table) : table;
  }
}

function constraintBroken({ type, notValid }: AddedConstraint): Broken | undefined {
  if (type === CONSTRAINT.INDEX) {
    return {
      rule: RULE.INDEX,
      message:
        "a UNIQUE, PRIMARY KEY, or EXCLUDE constraint builds its index under a lock: build it CONCURRENTLY in an online folder, then ADD CONSTRAINT ... USING INDEX",
    };
  }

  if (notValid) return undefined;

  if (type === CONSTRAINT.NOT_NULL) {
    return {
      rule: RULE.NOT_NULL,
      message: "add the NOT NULL constraint NOT VALID and validate it in an online folder",
    };
  }

  if (type === CONSTRAINT.CHECK || type === CONSTRAINT.FOREIGN_KEY) {
    return {
      rule: RULE.CONSTRAINT,
      message: `a ${type.toUpperCase()} on an existing table reads every row under its lock: ADD CONSTRAINT ... NOT VALID here, and VALIDATE CONSTRAINT in an online folder`,
    };
  }

  return undefined;
}

function dropBroken(operation: Operation, tables: Tables, declared: () => Declared): Broken[] {
  const wholeTable =
    operation.kind === OPERATION.DROP_TABLE || operation.kind === OPERATION.RENAME_TABLE;

  const oneColumn =
    operation.kind === OPERATION.DROP_COLUMN || operation.kind === OPERATION.RENAME_COLUMN;

  if (!wholeTable && !oneColumn) return [];
  const table = tables.nameBefore(operation.table);

  if (table === undefined) return [];

  const standing = wholeTable
    ? declared().tables.has(table)
    : declared().columnTypes.get(table)?.has(operation.column);

  if (!standing) return [];
  const name = wholeTable ? table : `${table}.${operation.column}`;

  return [
    {
      rule: RULE.DROP,
      message: `${name} is still declared in the previous snapshot, so the running deployment may read it: remove it from the schema module first, and drop it in a later migration; in place of a rename, add the new name beside it`,
    },
  ];
}

function transactionBroken(
  operation: Operation,
  tables: Tables,
  declared: () => Declared,
  provesNotNull: (table: string, column: string) => boolean,
): Broken[] {
  const online = (what: string): Broken => ({
    rule: RULE.ONLINE_ONLY,
    message: `${what} belongs in an online folder (-- vespin:online)`,
  });

  if (operation.kind === OPERATION.REINDEX) return [online("REINDEX")];

  if (operation.kind === OPERATION.CREATE_INDEX && operation.concurrently) {
    return [
      {
        rule: RULE.INDEX,
        message:
          "CREATE INDEX CONCURRENTLY cannot run in a transaction: move it to an online folder (-- vespin:online)",
      },
    ];
  }

  if (!("table" in operation)) return [];
  const table = tables.nameBefore(operation.table);

  if (table === undefined) return [];

  switch (operation.kind) {
    case OPERATION.CREATE_INDEX:
      return [
        {
          rule: RULE.INDEX,
          message: `an index on ${table} blocks its writes while it builds: use CREATE INDEX CONCURRENTLY IF NOT EXISTS in an online folder (-- vespin:online)`,
        },
      ];
    case OPERATION.VALIDATE:
      return [online("VALIDATE CONSTRAINT")];
    case OPERATION.ADD_CONSTRAINT:
      return [constraintBroken(operation.constraint) ?? []].flat();
    case OPERATION.ADD_COLUMN: {
      const constraints = operation.constraints.flatMap((one) => constraintBroken(one) ?? []);

      if (operation.volatile === undefined) return constraints;

      return [
        {
          rule: RULE.DEFAULT,
          message: `${table}.${operation.column} is filled by ${operation.volatile}, which is not known to be steady, so adding it rewrites the table: add it without the default, SET DEFAULT after, and backfill in an online folder`,
        },
        ...constraints,
      ];
    }

    case OPERATION.SET_NOT_NULL:
      if (provesNotNull(table, operation.column)) return [];

      return [
        {
          rule: RULE.NOT_NULL,
          message: `SET NOT NULL reads all of ${table} under an exclusive lock: add NOT NULL "${operation.column}" NOT VALID, and validate it in an earlier online folder, run in production before this merges`,
        },
      ];
    case OPERATION.SET_TYPE: {
      const from = declared().columnTypes.get(table)?.get(operation.column);

      if (!operation.converted && keepsBytes(from, operation.type)) return [];

      return [
        {
          rule: RULE.TYPE,
          message: `changing ${table}.${operation.column} from ${from ?? "an undeclared type"} to ${operation.type} rewrites the table: add a new column, backfill it online, and switch over`,
        },
      ];
    }

    default:
      return [];
  }
}

interface Block {
  readonly writes: boolean;
  readonly commits: boolean;
  readonly alters: boolean;
}

const WRITES: ReadonlySet<string> = new Set(["insert", "update", "delete", "merge"]);
const NOT_A_WRITE_AFTER: ReadonlySet<string> = new Set(["on", "for", "key"]);
const TRIGGER_TARGET: ReadonlySet<string> = new Set(["function", "procedure"]);

function commitsInLoop(tokens: readonly Token[]): boolean {
  let loops = 0;

  return tokens.some((token, index) => {
    if (hasWords([token], "loop"))
      loops += hasWords(tokens.slice(index - 1, index), "end") ? -1 : 1;

    return loops > 0 && hasWords([token], "commit");
  });
}

function readBlock(body: string): Block {
  const tokens = readStatements(body).flatMap((statement) => statement.tokens);

  return {
    writes: tokens.some(
      (token, index) =>
        token.kind === TOKEN.WORD &&
        ((WRITES.has(token.text) && !NOT_A_WRITE_AFTER.has(tokens[index - 1]?.text ?? "")) ||
          (token.text === "execute" && !TRIGGER_TARGET.has(tokens[index + 1]?.text ?? ""))),
    ),
    commits: commitsInLoop(tokens),
    alters: hasWords(tokens, "alter", "table") || hasWords(tokens, "lock", "table"),
  };
}

function runsAgain(operation: Operation): boolean {
  switch (operation.kind) {
    case OPERATION.CREATE_INDEX:
    case OPERATION.DROP_INDEX:
      return operation.concurrently && operation.guarded;
    case OPERATION.VALIDATE:
    case OPERATION.DROP_CONSTRAINT:
    case OPERATION.DROP_COLUMN:
    case OPERATION.DROP_TABLE:
    case OPERATION.DROP_OTHER:
      return operation.guarded;
    case OPERATION.REINDEX:
      return operation.concurrently;
    case OPERATION.DO: {
      const { writes, commits } = readBlock(operation.body);

      return !writes || commits;
    }

    case OPERATION.CLUSTER:
    case OPERATION.VACUUM:
    case OPERATION.SESSION:
      return true;
    default:
      return false;
  }
}

const LOCK_HEAVY: ReadonlySet<Operation["kind"]> = new Set([
  OPERATION.DROP_CONSTRAINT,
  OPERATION.DROP_COLUMN,
  OPERATION.DROP_TABLE,
  OPERATION.DROP_OTHER,
]);

const isLockHeavy = (operation: Operation): boolean =>
  LOCK_HEAVY.has(operation.kind) ||
  (operation.kind === OPERATION.DO && readBlock(operation.body).alters);

const isBackfill = (operation: Operation): boolean =>
  operation.kind === OPERATION.CALL ||
  (operation.kind === OPERATION.DO && readBlock(operation.body).writes);

function onlineBroken(operation: Operation, backfills: boolean): Broken[] {
  const broken: Broken[] = [];

  if (!runsAgain(operation)) {
    broken.push({
      rule: RULE.IDEMPOTENT,
      message:
        "an online statement must be safe to run again after a failure: CREATE INDEX CONCURRENTLY IF NOT EXISTS, DROP ... IF EXISTS (an index CONCURRENTLY), REINDEX ... CONCURRENTLY, VALIDATE CONSTRAINT, or a DO loop that commits each batch it writes",
    });
  }

  if (backfills && isLockHeavy(operation)) {
    broken.push({
      rule: RULE.MIXED,
      message: "this takes an exclusive lock beside a backfill: give each its own folder",
    });
  }

  return broken;
}

function neverBroken(operation: Operation): Broken[] {
  const refused =
    operation.kind === OPERATION.CLUSTER || (operation.kind === OPERATION.VACUUM && operation.full);

  return refused
    ? [
        {
          rule: RULE.NEVER,
          message:
            "CLUSTER and VACUUM FULL lock the table while they rewrite it, and are never allowed",
        },
      ]
    : [];
}

interface Markers {
  readonly allowed: ReadonlySet<string>;
  readonly malformed: readonly number[];
}

function readMarkers(statement: Statement): Markers {
  const allowed = new Set<string>();
  const malformed: number[] = [];

  for (const { text, line } of statement.comments) {
    const marker = MARKER.exec(text);

    if (marker === null) continue;
    const rule = ALLOW.exec(marker[1] ?? "")?.[1];

    if (rule !== undefined && ALLOWABLE.has(rule)) allowed.add(rule);
    else malformed.push(line);
  }

  return { allowed, malformed };
}

function checkFolder(migrations: Migrations, folder: Folder): Finding[] {
  let snapshot: Declared | undefined;

  const declared = (): Declared => {
    snapshot ??= migrations.declaredBefore(folder.name);

    return snapshot;
  };

  const tables = new Tables(declared);

  const provesNotNull = (table: string, column: string): boolean =>
    migrations.provesNotNullBefore(folder.name, table, column);

  const backfills = folder.statements.flatMap(operationsOf).some(isBackfill);

  const header: Finding[] = folder.headerMalformed
    ? [
        {
          folder: folder.name,
          line: 1,
          rule: RULE.HEADER,
          message:
            "an online folder opens with `-- vespin:online` as the start of its first line; anywhere else it runs as an ordinary folder",
        },
      ]
    : [];

  const found = folder.statements.flatMap((statement) => {
    const { allowed, malformed } = readMarkers(statement);

    const broken = operationsOf(statement).flatMap((operation) => {
      const found = [
        ...neverBroken(operation),
        ...dropBroken(operation, tables, declared),
        ...(folder.online
          ? [
              ...onlineBroken(operation, backfills),
              ...(operation.kind === OPERATION.DO ? operationsInBlock(operation.body) : [])
                .filter(({ kind }) => kind !== OPERATION.VALIDATE)
                .flatMap((inner) => [
                  ...dropBroken(inner, tables, declared),
                  ...transactionBroken(inner, tables, declared, provesNotNull),
                ]),
            ]
          : transactionBroken(operation, tables, declared, provesNotNull)),
      ];

      tables.apply(operation);

      return found;
    });

    return [
      ...malformed.map((line) => ({
        folder: folder.name,
        line,
        rule: RULE.MARKER,
        message: `write \`-- vespin:migration-safety allow <rule> <reason>\`, with one of ${[...ALLOWABLE].join(", ")}`,
      })),
      ...broken
        .filter(({ rule }) => !allowed.has(rule))
        .map((one) => ({ folder: folder.name, line: statement.tokens[0]?.line ?? 1, ...one })),
    ];
  });

  return [...header, ...found];
}

export function checkMigrations(directory: string, baseline: readonly string[]): Finding[] {
  const migrations = new Migrations(directory);
  const known = new Set(baseline);

  return migrations.names
    .filter((name) => !known.has(name))
    .flatMap((name) => {
      try {
        return checkFolder(migrations, migrations.read(name));
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : String(cause);

        throw new Error(`${name} cannot be checked: ${reason}`, { cause });
      }
    });
}
