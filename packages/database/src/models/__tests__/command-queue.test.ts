import { randomBytes, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { DEVICE_AGENT_REQUEST_KIND } from "@repo/features/device-agent-wire";
import {
  MACHINE_COMMAND_KIND,
  type MachineCommandResult,
} from "@repo/features/machine-command-wire";
import { SANDBOX_OUTCOME, SANDBOX_REQUEST_KIND } from "@repo/features/sandbox-request-wire";
import { asc, eq } from "drizzle-orm";
import { Effect, Option, Redacted, Result } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { organization, user } from "../../schemas/auth.js";
import { COMMAND_FAMILY, commandTable } from "../../schemas/command.js";
import { sandboxTable } from "../../schemas/sandbox.js";
import {
  deviceDb,
  getTestDB,
  hostSandboxOn,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openHost,
} from "../../testing/index.js";
import {
  answerDeviceAgentRequest,
  claimDeviceAgentRequest,
  queueDeviceAgentRequest,
  withdrawDeviceAgentRequest,
} from "../device-agent-store.js";
import { recordHostSandbox } from "../host-sandboxes.js";
import {
  claimMachineCommand,
  claimMachineCommands,
  queueMachineCommand,
  settleAgentMachineCommands,
  withdrawMachineCommand,
} from "../machine-command-store.js";
import { parseKeyRing } from "../provider-key-seal.js";
import {
  answerSandboxRequest,
  claimSandboxRequest,
  queueSandboxRequest,
  takeSandboxRequestOutcome,
} from "../sandbox-request-store.js";

const MIGRATION = "20261231042618_command_queue";

const SINCE = new Date(0);
const SHELL_ONLY = [MACHINE_COMMAND_KIND.SHELL];

const RESULT: MachineCommandResult = {
  exitCode: 0,
  stdout: "main\n",
  stderr: "",
  truncated: false,
  timedOut: false,
};

const ring = Result.getOrThrow(
  parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
);

const commandsOf = (userId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select()
      .from(commandTable)
      .where(eq(commandTable.userId, userId))
      .orderBy(asc(commandTable.family)),
  );

const oneOfEach = Effect.gen(function* () {
  const db = yield* Database;
  const userId = yield* openAccount;
  const host = yield* openHost(userId);
  const { organizationId, deviceId } = host;
  const agentId = yield* openAgentOnOwnTask(userId, organizationId);

  yield* db
    .update(agentTable)
    .set({ machine: AGENT_MACHINE.DEVICE, deviceId })
    .where(eq(agentTable.id, agentId));
  const vm = hostSandboxOn(host, { agentId });
  yield* recordHostSandbox(vm);

  const [sandbox] = yield* db
    .select({ id: sandboxTable.id })
    .from(sandboxTable)
    .where(eq(sandboxTable.providerRef, vm.name));

  const [read, vmDelete, shell] = [randomUUID(), randomUUID(), randomUUID()];
  yield* queueDeviceAgentRequest(userId, {
    id: read,
    agentId,
    kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
    args: { path: "notes.txt" },
  });
  yield* queueSandboxRequest(ring, userId, {
    id: vmDelete,
    deviceId,
    sandboxName: vm.name,
    request: { kind: SANDBOX_REQUEST_KIND.DELETE, args: {} },
  });
  yield* queueMachineCommand(
    userId,
    { id: shell, kind: MACHINE_COMMAND_KIND.SHELL, command: "git status", timeoutSeconds: 60 },
    deviceId,
    agentId,
  );

  return {
    userId,
    deviceId,
    organizationId,
    agentId,
    sandboxId: sandbox?.id,
    sandboxName: vm.name,
    ids: { read, vmDelete, shell },
    onDevice: yield* deviceDb(userId, deviceId),
    own: yield* memberDb(userId),
  };
});

type Queued = Effect.Success<typeof oneOfEach>;

const claimEach = ({ onDevice, own, deviceId, ids }: Queued) =>
  Effect.all([
    Effect.map(claimDeviceAgentRequest(onDevice, ids.read), Option.isSome),
    Effect.map(claimSandboxRequest(ring, onDevice, ids.vmDelete), Option.isSome),
    Effect.map(claimMachineCommand(own, ids.shell, SINCE, SHELL_ONLY, deviceId), Option.isSome),
  ]);

const settleEach = ({ onDevice, agentId, ids }: Queued) =>
  Effect.all([
    answerDeviceAgentRequest(onDevice, ids.read, {
      kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
      bytes: new TextEncoder().encode("line one\n"),
    }),
    answerSandboxRequest(ring, onDevice, ids.vmDelete, {
      outcome: SANDBOX_OUTCOME.DONE,
      answer: { kind: SANDBOX_REQUEST_KIND.DELETE },
    }),
    settleAgentMachineCommands({ id: agentId }, RESULT),
  ]);

it.layer(getTestDB())("the command queue", (it) => {
  it.effect("holds what each of the three queues holds, until it is withdrawn", () =>
    Effect.gen(function* () {
      const queued = yield* oneOfEach;
      const { userId, deviceId, organizationId, agentId, sandboxId, sandboxName, ids } = queued;
      const waiting = { userId, deviceId, organizationId, claimedAt: null, settledAt: null };

      expect(yield* commandsOf(userId)).toEqual([
        expect.objectContaining({
          ...waiting,
          id: ids.read,
          family: COMMAND_FAMILY.AGENT_REQUEST,
          kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
          agentId,
          args: { path: "notes.txt" },
        }),
        expect.objectContaining({
          ...waiting,
          id: ids.shell,
          family: COMMAND_FAMILY.MACHINE_COMMAND,
          kind: MACHINE_COMMAND_KIND.SHELL,
          agentId,
          command: "git status",
          timeoutSeconds: 60,
          args: null,
          result: null,
        }),
        expect.objectContaining({
          ...waiting,
          id: ids.vmDelete,
          family: COMMAND_FAMILY.SANDBOX_REQUEST,
          kind: SANDBOX_REQUEST_KIND.DELETE,
          sandboxId,
          sandboxName,
          sealedArgs: expect.any(String),
          sealedOutcome: null,
        }),
      ]);

      yield* claimEach(queued);
      yield* settleEach(queued);
      const settled = { claimedAt: expect.any(Date), settledAt: expect.any(Date) };

      expect(yield* commandsOf(userId)).toEqual([
        expect.objectContaining({ ...settled, id: ids.read }),
        expect.objectContaining({ ...settled, id: ids.shell, result: RESULT }),
        expect.objectContaining({
          ...settled,
          id: ids.vmDelete,
          sealedOutcome: expect.any(String),
        }),
      ]);

      yield* withdrawDeviceAgentRequest(userId, ids.read);
      yield* withdrawMachineCommand(userId, ids.shell);
      yield* takeSandboxRequestOutcome(ring, userId, ids.vmDelete);
      expect(yield* commandsOf(userId)).toEqual([]);
    }),
  );

  it.effect("hands each command to one claim, and none to another account's", () =>
    Effect.gen(function* () {
      const queued = yield* oneOfEach;
      const { onDevice, own } = yield* oneOfEach;

      expect(yield* claimEach({ ...queued, onDevice, own })).toEqual([false, false, false]);
      expect(
        (yield* claimMachineCommands(own, SINCE, SHELL_ONLY, queued.deviceId)).map(({ id }) => id),
      ).not.toContain(queued.ids.shell);
      expect((yield* commandsOf(queued.userId)).map(({ claimedAt }) => claimedAt)).toEqual([
        null,
        null,
        null,
      ]);

      expect(yield* claimEach(queued)).toEqual([true, true, true]);
      expect(yield* claimEach(queued)).toEqual([false, false, false]);
      expect(yield* claimMachineCommands(queued.own, SINCE, SHELL_ONLY, queued.deviceId)).toEqual(
        [],
      );
    }),
  );

  it.effect("hands every waiting machine command to a claim that names none", () =>
    Effect.gen(function* () {
      const { own, deviceId, ids, userId } = yield* oneOfEach;
      const claimed = yield* claimMachineCommands(own, SINCE, SHELL_ONLY, deviceId);

      expect(claimed.map(({ id }) => id)).toEqual([ids.shell]);
      expect(yield* commandsOf(userId)).toContainEqual(
        expect.objectContaining({ id: ids.shell, claimedAt: expect.any(Date) }),
      );
    }),
  );

  it.effect("backfilled, holds the rows that stood before it", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const db = yield* Database;
      const waiting = yield* oneOfEach;
      const settled = yield* oneOfEach;
      yield* claimEach(settled);
      yield* settleEach(settled);

      const held = Effect.map(
        Effect.all([commandsOf(waiting.userId), commandsOf(settled.userId)]),
        (rows) =>
          rows
            .flat()
            .map((row) =>
              row.family === COMMAND_FAMILY.MACHINE_COMMAND
                ? { ...row, settledAt: row.settledAt !== null }
                : row,
            ),
      );

      const mirrored = yield* held;
      yield* db.delete(commandTable);
      const statements = yield* migrationStatements(MIGRATION);
      yield* Effect.forEach(
        statements.filter((statement) => statement.startsWith('INSERT INTO "command"')),
        (statement) => client.unsafe(statement),
      );

      expect(mirrored).toHaveLength(6);
      expect(yield* held).toEqual(mirrored);
    }),
  );

  it.effect("still hands out a VM's delete once its workspace is gone", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { userId, organizationId, onDevice, sandboxName, ids } = yield* oneOfEach;
      yield* db.delete(organization).where(eq(organization.id, organizationId));

      expect(yield* commandsOf(userId)).toContainEqual(
        expect.objectContaining({
          id: ids.vmDelete,
          organizationId: null,
          sandboxId: null,
          sandboxName,
        }),
      );
      expect(Option.isSome(yield* claimSandboxRequest(ring, onDevice, ids.vmDelete))).toBe(true);
    }),
  );

  it.effect("goes with its member", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { userId } = yield* oneOfEach;
      yield* db.delete(user).where(eq(user.id, userId));

      expect(yield* commandsOf(userId)).toEqual([]);
    }),
  );

  it.effect("takes a command's Blob key from whichever queue has one", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const { userId, ids } = yield* oneOfEach;
      yield* client`alter table device_agent_request add column bytes_blob_key text, add column byte_count integer`;
      yield* client`alter table machine_command add column recording_blob_key text, add column recording_bytes integer`;
      yield* client`update device_agent_request set bytes_blob_key = 'answers/a', byte_count = 9 where id = ${ids.read}`;
      yield* client`update machine_command set recording_blob_key = 'recordings/b', recording_bytes = 12 where id = ${ids.shell}`;

      const keys = (yield* commandsOf(userId)).map(({ blobKey, blobBytes }) => [
        blobKey,
        blobBytes,
      ]);

      expect(keys).toEqual([
        ["answers/a", 9],
        ["recordings/b", 12],
        [null, null],
      ]);
    }),
  );
});
