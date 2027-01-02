import assert from "node:assert/strict";
import { it } from "vitest";
import { LocalDatabaseFailed } from "./local-database.js";
import { sqliteErrorCodeOf } from "./sqlite-error-code.js";

const wrapped = (words: string) =>
  new Error(`Calling the 'execAsync' function has failed\n→ Caused by: ${words}`);

it.each([
  ["Error code 13: database or disk is full", "SQLITE_FULL"],
  ["Error code 11: database disk image is malformed", "SQLITE_CORRUPT"],
  ["Error code 5: database is locked", "SQLITE_BUSY"],
  ["Error code 6: database table is locked", "SQLITE_LOCKED"],
  ["Error code 14: unable to open database file", "SQLITE_CANTOPEN"],
  ["Error code 26: file is not a database", "SQLITE_NOTADB"],
  ["Error code 3338: disk I/O error", "SQLITE_IOERR"],
  ["database or disk is full", "SQLITE_FULL"],
  ["database disk image is malformed", "SQLITE_CORRUPT"],
  ["database is locked", "SQLITE_BUSY"],
  ["database table is locked: tasks", "SQLITE_LOCKED"],
  ["disk I/O error", "SQLITE_IOERR"],
  ["Could not open database", "SQLITE_CANTOPEN"],
  ["Error code 99: unheard of", undefined],
  ["no such table: tasks", undefined],
])("classifies %j as %s", (words, code) => {
  assert.equal(sqliteErrorCodeOf(wrapped(words)), code);
});

it("finds the code beneath the errors that wrap it, and none in what is no error", () => {
  const failed = new LocalDatabaseFailed({
    accountId: "account-1",
    cause: new Error("unknown", { cause: wrapped("database or disk is full") }),
  });

  const circular = new Error("round");
  circular.cause = circular;

  assert.equal(sqliteErrorCodeOf(failed), "SQLITE_FULL");
  assert.equal(sqliteErrorCodeOf(circular), undefined);
  assert.equal(sqliteErrorCodeOf(undefined), undefined);
});
