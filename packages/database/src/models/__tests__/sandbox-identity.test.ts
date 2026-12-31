import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { asc, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { agentSandboxTable } from "../../schemas/agent-sandbox.js";
import { agentSessionSandboxTable } from "../../schemas/agent-session-sandbox.js";
import { organization } from "../../schemas/auth.js";
import { HOST_SANDBOX_STATE, hostSandboxTable } from "../../schemas/host-sandbox.js";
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

const LINK_BACKFILL_MIGRATION = "20261231040539_sandbox_satellite_ids_backfill";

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

const ranAgain = Effect.fnUntraced(function* (migration: string) {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(migration);
  yield* Effect.forEach(statements, (statement) => client.unsafe(statement));
});

const SATELLITES = [
  { table: hostSandboxTable, ref: hostSandboxTable.name },
  { table: agentSandboxTable, ref: agentSandboxTable.sandboxName },
  { table: agentSessionSandboxTable, ref: agentSessionSandboxTable.instanceId },
];

const linksOf = (names: readonly string[]) =>
  Effect.flatMap(Database, (db) =>
    Effect.forEach(SATELLITES, ({ table, ref }) =>
      db
        .select({ ref, sandboxId: table.sandboxId })
        .from(table)
        .where(inArray(ref, [...names]))
        .orderBy(asc(ref)),
    ),
  );

const unlinked = (names: readonly string[]) =>
  Effect.flatMap(Database, (db) =>
    Effect.forEach(SATELLITES, ({ table, ref }) =>
      db
        .update(table)
        .set({ sandboxId: null })
        .where(inArray(ref, [...names])),
    ),
  );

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
      { ...agents, providerRef: instabox, provider: SANDBOX_PROVIDER.INSTABOX, createdAt: USED },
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
  it.effect("is one row however it was recorded, made when first recorded", () =>
    Effect.gen(function* () {
      const { names, expected } = yield* everyPath;
      const recorded = yield* identitiesOf(names);

      expect(recorded).toHaveLength(names.length);
      expect(recorded).toEqual(
        expect.arrayContaining(expected.map((row) => expect.objectContaining(row))),
      );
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

  it.effect("is named by id in every table that names it, once written or backfilled", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { agentId, names } = yield* everyPath;
      const [vercel, instabox, , vm] = names;
      const ids = new Map((yield* identitiesOf(names)).map((row) => [row.providerRef, row.id]));
      const linked = yield* linksOf(names);

      expect(linked.map((rows) => rows.map(({ ref }) => ref).sort())).toEqual(
        [[vm], [vercel, instabox, vm], [vercel]].map((refs) => refs.sort()),
      );
      expect(linked.flat()).toEqual(
        linked.flat().map(({ ref }) => ({ ref, sandboxId: ids.get(ref) })),
      );

      yield* unlinked(names);
      yield* ranAgain(LINK_BACKFILL_MIGRATION);
      expect(yield* linksOf(names)).toEqual(linked);

      const moved = `m_${randomUUID()}`;
      yield* db
        .update(agentSessionSandboxTable)
        .set({ instanceId: moved })
        .where(eq(agentSessionSandboxTable.agentId, agentId));
      const [identity] = yield* identitiesOf([moved]);
      const links = yield* linksOf([moved]);

      expect(identity).toMatchObject({ agentId, provider: SANDBOX_PROVIDER.VERCEL });
      expect(links.flat()).toEqual([{ ref: moved, sandboxId: identity?.id }]);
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
