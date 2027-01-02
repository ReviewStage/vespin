import { DatabaseSync } from "node:sqlite";

interface EarlierWrite {
  readonly name: string;
  readonly input: unknown;
}

export function earlierOutboxLaid(file: string, writes: readonly EarlierWrite[]): void {
  const database = new DatabaseSync(file);
  database.exec(`CREATE TABLE outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    input TEXT NOT NULL,
    kept_at INTEGER
  )`);

  const laid = database.prepare(
    "INSERT INTO outbox (name, idempotency_key, input, kept_at) VALUES (?, ?, ?, ?)",
  );

  for (const [at, { name, input }] of writes.entries()) {
    laid.run(name, `earlier-${at}`, JSON.stringify(input), at);
  }

  database.close();
}
