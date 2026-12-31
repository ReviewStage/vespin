import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  claimMachineCommand,
  queueMachineCommand,
  settleMachineCommand,
} from "@repo/database/models/machine-command-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import {
  MACHINE_COMMANDS_READ,
  machineCommandsOfLiveRows,
} from "@repo/features/machine-command-live";
import {
  MACHINE_COMMAND_KIND,
  type MachineCommand,
  type MachineCommandKind,
  machineCommandKindsQuery,
} from "@repo/features/machine-command-wire";
import { sql } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { machineCommandsRead } from "./machine-commands.js";

const now = Effect.map(Clock.currentTimeMillis, (millis) => new Date(millis));

const liveCommandsOf = (userId: string, kinds: readonly MachineCommandKind[]) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      machineCommandsRead.statements({
        userId,
        kinds: machineCommandKindsQuery(kinds),
        device: "",
      }),
    );

    const sqlClient = yield* SqlClient.SqlClient;

    const commands = yield* sqlClient.unsafe(statements.commands.sql, [
      ...statements.commands.params,
    ]);

    return machineCommandsOfLiveRows(
      yield* Schema.decodeUnknownEffect(MACHINE_COMMANDS_READ.rows)({ commands }),
    );
  });

const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  return { owner, other };
});

const command = (timeoutSeconds = 60): MachineCommand => ({
  id: randomUUID(),
  kind: MACHINE_COMMAND_KIND.SHELL,
  command: "git branch --show-current",
  timeoutSeconds,
});

const queueOtherKind = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = randomUUID();
    const queuedAt = (yield* now).toISOString();
    yield* db.execute(
      sql`INSERT INTO command (id, family, user_id, kind, timeout_seconds, created_at)
          VALUES (${id}, 'machine_command', ${userId}, 'browser', 30, ${queuedAt})`,
    );

    return id;
  });

const SHELL_ONLY = [MACHINE_COMMAND_KIND.SHELL];

it.layer(getTestDB())("the account's Mac commands' live read", (it) => {
  it.effect(
    "the live statement delivers the account's unanswered commands of the kinds named, one is claimed once and by its own account alone, and it leaves once answered",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const since = yield* now;
        const [first, second] = [command(), command(30)];
        yield* queueMachineCommand(owner, first);
        yield* queueMachineCommand(owner, second);
        yield* queueOtherKind(owner);
        yield* queueMachineCommand(other, command());

        assert.deepEqual(
          (yield* liveCommandsOf(owner, SHELL_ONLY)).map(({ id }) => id).toSorted(),
          [first.id, second.id].toSorted(),
          "a row of a kind not named is left out",
        );
        assert.equal(
          (yield* liveCommandsOf(other, SHELL_ONLY)).length,
          1,
          "another's are their own",
        );

        assert.deepEqual(
          yield* claimMachineCommand(yield* memberDb(other), second.id, since, SHELL_ONLY),
          Option.none(),
        );
        assert.deepEqual(
          yield* claimMachineCommand(yield* memberDb(owner), second.id, since, SHELL_ONLY),
          Option.some(second),
        );
        assert.deepEqual(
          yield* claimMachineCommand(yield* memberDb(owner), second.id, since, SHELL_ONLY),
          Option.none(),
        );
        assert.deepEqual(
          (yield* liveCommandsOf(owner, SHELL_ONLY)).map(({ id }) => id).toSorted(),
          [first.id, second.id].toSorted(),
          "a claimed command stays while it runs",
        );

        yield* settleMachineCommand(yield* memberDb(owner), second.id, { refused: "Not run." });
        assert.deepEqual(yield* liveCommandsOf(owner, SHELL_ONLY), [first]);
      }),
  );
});
