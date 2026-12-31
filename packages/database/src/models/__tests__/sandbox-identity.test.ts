import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { asc, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { organization } from "../../schemas/auth.js";
import { HOST_SANDBOX_STATE } from "../../schemas/host-sandbox.js";
import { sandboxTable } from "../../schemas/sandbox.js";
import {
  getTestDB,
  hostSandboxOn,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openHost,
} from "../../testing/index.js";
import { recordAgentSandboxBooting } from "../agent-sandboxes.js";
import { adoptedSessionSandbox } from "../agent-session-sandboxes.js";
import { recordHostSandbox } from "../host-sandboxes.js";
import { recordAgentSandboxOwner, recordSandboxOwner } from "../sandbox-owners.js";

const BACKFILL_MIGRATION = "20261231035454_sandbox_identity_backfill";

const MADE = new Date("2026-12-31T12:00:00Z");
const USED = new Date("2026-12-31T12:05:00Z");

const identitiesOf = (names: readonly string[]) =>
  Effect.flatMap(Database, (db) =>
    db
      .select()
      .from(sandboxTable)
      .where(inArray(sandboxTable.providerRef, [...names]))
      .orderBy(asc(sandboxTable.providerRef)),
  );

const backfilled = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(BACKFILL_MIGRATION);
  yield* Effect.forEach(statements, (statement) => client.unsafe(statement));
});

const everyPath = Effect.gen(function* () {
  const userId = yield* openAccount;
  const host = yield* openHost(userId);
  const { organizationId, deviceId } = host;
  const agentId = yield* openAgentOnOwnTask(userId, organizationId);
  const vercel = `agent-sandbox-${randomUUID()}`;
  const instabox = `m_${randomUUID()}`;
  const builder = `m_${randomUUID()}`;
  const vm = hostSandboxOn(host, { agentId });

  yield* recordAgentSandboxOwner(vercel, agentId, SANDBOX_PROVIDER.VERCEL, MADE);
  yield* recordAgentSandboxBooting(agentId, vercel, USED);
  yield* adoptedSessionSandbox(
    { sessionId: randomUUID(), agentId, recordedAt: USED },
    { provider: SANDBOX_PROVIDER.VERCEL, namespace: "", instanceId: vercel },
  );
  yield* recordAgentSandboxBooting(agentId, instabox, USED);
  yield* recordAgentSandboxOwner(instabox, agentId, SANDBOX_PROVIDER.INSTABOX, MADE);
  yield* recordSandboxOwner(
    { sandboxName: builder, organizationId, agentId: null, userId: null, createdAt: MADE },
    SANDBOX_PROVIDER.INSTABOX,
  );
  yield* recordHostSandbox(vm);
  yield* recordAgentSandboxBooting(agentId, vm.name, USED);

  const agents = { organizationId, userId, agentId, deviceId: null, createdAt: MADE };

  return {
    organizationId,
    agentId,
    names: [vercel, instabox, builder, vm.name],
    expected: [
      { ...agents, providerRef: vercel, provider: SANDBOX_PROVIDER.VERCEL },
      { ...agents, providerRef: instabox, provider: SANDBOX_PROVIDER.INSTABOX },
      {
        ...agents,
        providerRef: builder,
        provider: SANDBOX_PROVIDER.INSTABOX,
        userId: null,
        agentId: null,
      },
      {
        ...agents,
        providerRef: vm.name,
        provider: SANDBOX_PROVIDER.HOST,
        deviceId,
        createdAt: expect.any(Date),
      },
    ],
  };
});

it.layer(getTestDB())("a sandbox's identity", (it) => {
  it.effect("is one row however it was recorded, and the backfill writes the same one", () =>
    Effect.gen(function* () {
      const { names, expected } = yield* everyPath;
      const mirrored = yield* identitiesOf(names);

      expect(mirrored).toHaveLength(names.length);
      expect(mirrored).toEqual(
        expect.arrayContaining(expected.map((row) => expect.objectContaining(row))),
      );

      yield* backfilled;
      expect(yield* identitiesOf(names)).toEqual(mirrored);

      yield* Effect.flatMap(Database, (db) =>
        db.delete(sandboxTable).where(inArray(sandboxTable.providerRef, names)),
      );
      yield* backfilled;

      const withoutId = (rows: typeof mirrored) => rows.map(({ id: _id, ...row }) => row);
      expect(withoutId(yield* identitiesOf(names))).toEqual(withoutId(mirrored));
    }),
  );

  it.effect("follows a deleted host VM's name to the host that takes it", () =>
    Effect.gen(function* () {
      const [first, second] = [
        yield* openHost(yield* openAccount),
        yield* openHost(yield* openAccount),
      ];

      const vm = hostSandboxOn(first, {});

      yield* recordHostSandbox({ ...vm, desiredState: HOST_SANDBOX_STATE.DELETED });
      const [before] = yield* identitiesOf([vm.name]);
      yield* recordHostSandbox({ ...vm, ...second });

      expect(yield* identitiesOf([vm.name])).toEqual([{ ...before, ...second }]);
    }),
  );

  it.effect("backfilled over a row that lacks its owner, takes the owner's", () =>
    Effect.gen(function* () {
      const { names } = yield* everyPath;
      const other = yield* openHost(yield* openAccount);
      const mirrored = yield* identitiesOf(names);
      const [vercel = ""] = names;

      yield* Effect.flatMap(Database, (db) =>
        db
          .update(sandboxTable)
          .set({
            organizationId: other.organizationId,
            userId: other.userId,
            provider: null,
            createdAt: USED,
          })
          .where(eq(sandboxTable.providerRef, vercel)),
      );
      yield* backfilled;

      expect(yield* identitiesOf(names)).toEqual(mirrored);
    }),
  );

  it.effect("outlives its agent, and goes with its workspace", () =>
    Effect.gen(function* () {
      const { organizationId, agentId, names } = yield* everyPath;
      const db = yield* Database;
      const before = yield* identitiesOf(names);

      yield* db.delete(agentTable).where(eq(agentTable.id, agentId));
      expect(yield* identitiesOf(names)).toEqual(before.map((row) => ({ ...row, agentId: null })));

      yield* db.delete(organization).where(eq(organization.id, organizationId));
      expect(yield* identitiesOf(names)).toEqual([]);
    }),
  );
});
