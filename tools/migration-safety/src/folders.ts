import { closeSync, openSync, readdirSync, readFileSync, readSync } from "node:fs";
import { join } from "node:path";
import { CONSTRAINT, OPERATION, operationsOf } from "./operations.ts";
import { readStatements, type Statement } from "./tokens.ts";

const ROOT_ID = "00000000-0000-0000-0000-000000000000";
const SNAPSHOT_HEAD_BYTES = 1024;
const SNAPSHOT_ID = /"id":\s*"([^"]+)"/;
const ONLINE_MARK = "-- vespin:online";
const ONLINE_MARK_ANYWHERE = /^\s*--\s*vespin:online\b/m;
const ONLINE_HEADER = /^-- vespin:online(?: [a-z_][a-z0-9_]*)+$/;

export interface Folder {
  readonly name: string;
  readonly online: boolean;
  readonly headerMalformed: boolean;
  readonly statements: readonly Statement[];
}

interface Snapshot {
  readonly prevIds: readonly string[];
  readonly ddl: readonly {
    readonly entityType: string;
    readonly name: string;
    readonly schema?: string;
    readonly table?: string;
    readonly type?: string;
  }[];
}

export interface Declared {
  readonly tables: ReadonlySet<string>;
  readonly columnTypes: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

const qualified = (schema: string | undefined, name: string): string =>
  schema === undefined || schema === "public" ? name : `${schema}.${name}`;

export class Migrations {
  readonly #directory: string;
  readonly #folders = new Map<string, Folder>();
  readonly names: readonly string[];
  #folderOfSnapshot: ReadonlyMap<string, string> | undefined;

  constructor(directory: string) {
    this.#directory = directory;
    this.names = readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  }

  read(name: string): Folder {
    const kept = this.#folders.get(name);

    if (kept !== undefined) return kept;
    const source = readFileSync(join(this.#directory, name, "migration.sql"), "utf8");
    const online = source.startsWith(ONLINE_MARK);

    const headerMalformed =
      ONLINE_MARK_ANYWHERE.test(source) && !ONLINE_HEADER.test(source.split(/\r?\n/, 1)[0] ?? "");

    const folder = { name, online, headerMalformed, statements: readStatements(source) };
    this.#folders.set(name, folder);

    return folder;
  }

  declaredBefore(name: string): Declared {
    const tables = new Set<string>();
    const columnTypes = new Map<string, Map<string, string>>();

    for (const id of this.#snapshot(name).prevIds) {
      if (id === ROOT_ID) continue;
      const parent = this.#snapshotFolders().get(id);

      if (parent === undefined) {
        throw new Error(`${name}/snapshot.json names a parent, ${id}, that no folder holds`);
      }

      for (const entity of this.#snapshot(parent).ddl) {
        if (entity.entityType === "tables") tables.add(qualified(entity.schema, entity.name));

        if (entity.entityType === "columns" && entity.table !== undefined) {
          const table = qualified(entity.schema, entity.table);
          const columns = columnTypes.get(table) ?? new Map<string, string>();
          columns.set(entity.name, entity.type ?? "");
          columnTypes.set(table, columns);
        }
      }
    }

    return { tables, columnTypes };
  }

  provesNotNullBefore(name: string, table: string, column: string): boolean {
    const pending = new Set<string>();
    const proven = new Set<string>();

    for (const earlier of this.names) {
      if (earlier >= name) break;

      for (const operation of this.read(earlier).statements.flatMap(operationsOf)) {
        if (operation.kind === OPERATION.ADD_CONSTRAINT && operation.table === table) {
          const { requires, notValid, type } = operation.constraint;

          if (requires !== column) continue;

          if (type !== CONSTRAINT.CHECK && type !== CONSTRAINT.NOT_NULL) continue;
          (notValid ? pending : proven).add(operation.name);
        }

        if (operation.kind === OPERATION.VALIDATE && operation.table === table) {
          if (pending.delete(operation.name)) proven.add(operation.name);
        }

        if (operation.kind === OPERATION.DROP_CONSTRAINT && operation.table === table) {
          pending.delete(operation.name);
          proven.delete(operation.name);
        }
      }
    }

    return proven.size > 0;
  }

  #snapshot(name: string): Snapshot {
    return JSON.parse(readFileSync(join(this.#directory, name, "snapshot.json"), "utf8"));
  }

  #snapshotFolders(): ReadonlyMap<string, string> {
    this.#folderOfSnapshot ??= new Map(
      this.names.map((name) => [this.#snapshotId(name), name] as const),
    );

    return this.#folderOfSnapshot;
  }

  #snapshotId(name: string): string {
    const head = Buffer.alloc(SNAPSHOT_HEAD_BYTES);
    const file = openSync(join(this.#directory, name, "snapshot.json"), "r");

    try {
      readSync(file, head, 0, SNAPSHOT_HEAD_BYTES, 0);
    } finally {
      closeSync(file);
    }

    return SNAPSHOT_ID.exec(head.toString("utf8"))?.[1] ?? "";
  }
}
