import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { getTestDB, migrationStatements } from "../../testing/index.js";

const MIGRATIONS = [
  "20270102055527_drop_claude_session_entries",
  "20270102055535_tombstone_session_entry_blobs",
];

it.layer(getTestDB())("dropping the stored session entries", (it) => {
  it.effect("tombstones the objects they named, and leaves a segment's object alone", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const former = `session-entries/${randomUUID()}`;
      const segment = `session-segments/${randomUUID()}`;
      yield* client`create table claude_session_entries (id bigint)`;
      yield* client`create table claude_broken_sessions (session_id text)`;
      yield* client`create function claude_session_blob_refs() returns trigger language plpgsql
        as 'begin return null; end'`;
      yield* client`insert into claude_session_blob (key, refs) values (${former}, 2), (${segment}, 1)`;

      yield* Effect.forEach(MIGRATIONS, (migration) =>
        Effect.flatMap(migrationStatements(migration), (statements) =>
          client.withTransaction(
            Effect.forEach(statements, (statement) => client.unsafe(statement)),
          ),
        ),
      );

      expect(yield* client`select key from claude_session_blob`).toEqual([{ key: segment }]);
      expect(yield* client`select key from attachment_blob_tombstone`).toEqual([{ key: former }]);
    }),
  );
});
