import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { AGENT_SANDBOX_BEAT_KIND, AGENT_SANDBOX_STATE } from "../../schemas/agent-sandbox.js";
import { organization } from "../../schemas/auth.js";
import { HOST_SANDBOX_KIND, HOST_SANDBOX_STATE } from "../../schemas/host-sandbox.js";
import { sandboxPresenceTable, sandboxTable } from "../../schemas/sandbox.js";
import {
  getTestDB,
  hostSandboxOn,
  openAccount,
  openAgentOnOwnTask,
  openHost,
  openWorkspace,
} from "../../testing/index.js";
import { recordAgentSandboxBeat, releaseAgentSandboxBeat } from "../agent-sandbox-holds.js";
import {
  recordAgentSandboxBooted,
  recordAgentSandboxBooting,
  recordAgentSandboxReplaced,
} from "../agent-sandboxes.js";
import { adoptedSessionSandbox } from "../agent-session-sandboxes.js";
import { markHostSandboxWanted, recordHostSandbox } from "../host-sandboxes.js";
import {
  recordAgentSandboxOwner,
  recordSandboxOwner,
  recordSandboxProvider,
} from "../sandbox-owners.js";

const MADE = new Date("2026-12-23T12:00:00Z");
const USED = new Date("2026-12-23T12:05:00Z");

const identityOf = (name: string) =>
  Effect.flatMap(Database, (db) =>
    db.select().from(sandboxTable).where(eq(sandboxTable.providerRef, name)),
  );

const MIRRORED =
  "provider_ref, kind, organization_id, user_id, agent_id, device_id, state, used_at, booting_since, release_attempted_at, delete_pending_since, desired_state, started_at, last_used_at, session, image_digest, arch, tags";

const drift = Effect.flatMap(SqlClient.SqlClient, (client) =>
  client.unsafe(
    `(select ${MIRRORED} from sandbox except select ${MIRRORED} from sandbox_source)
     union all (select ${MIRRORED} from sandbox_source except select ${MIRRORED} from sandbox)`,
  ),
);

const agentBox = Effect.gen(function* () {
  const userId = yield* openAccount;
  const organizationId = yield* openWorkspace(userId);
  const agentId = yield* openAgentOnOwnTask(userId, organizationId);

  return { userId, organizationId, agentId, name: `agent-sandbox-${randomUUID()}` };
});

it.layer(getTestDB())("a sandbox's one identity", (it) => {
  it.effect("keeps its id and provider from boot through owner, use, and release", () =>
    Effect.gen(function* () {
      const { userId, organizationId, agentId, name } = yield* agentBox;

      yield* recordAgentSandboxBooting(agentId, name, MADE);
      const [booting] = yield* identityOf(name);
      yield* recordAgentSandboxOwner(name, agentId, MADE);
      yield* recordSandboxProvider(name, SANDBOX_PROVIDER.SAIL);
      yield* recordAgentSandboxBooted(name, USED);
      yield* recordAgentSandboxReplaced(name);

      expect(booting).toMatchObject({ state: AGENT_SANDBOX_STATE.LIVE, bootingSince: MADE });
      expect(yield* identityOf(name)).toMatchObject([
        {
          id: booting?.id,
          provider: SANDBOX_PROVIDER.SAIL,
          kind: HOST_SANDBOX_KIND.AGENT,
          organizationId,
          userId,
          agentId,
          state: AGENT_SANDBOX_STATE.RELEASED,
          usedAt: USED,
          bootingSince: null,
          createdAt: MADE,
        },
      ]);
      expect(yield* drift).toEqual([]);
    }),
  );

  it.effect("takes its provider from the session that adopts it", () =>
    Effect.gen(function* () {
      const { agentId, name } = yield* agentBox;

      yield* recordAgentSandboxBooting(agentId, name, MADE);
      yield* adoptedSessionSandbox(
        { sessionId: randomUUID(), agentId, recordedAt: USED },
        { provider: SANDBOX_PROVIDER.VERCEL, namespace: "", instanceId: name },
      );

      expect(yield* identityOf(name)).toMatchObject([{ provider: SANDBOX_PROVIDER.VERCEL }]);
    }),
  );

  it.effect("holds a beat only while the old table does", () =>
    Effect.gen(function* () {
      const { agentId, name } = yield* agentBox;
      const beat = { kind: AGENT_SANDBOX_BEAT_KIND.VIEW, holder: "viewer" };

      const beats = Effect.flatMap(Database, (db) =>
        db
          .select({ holder: sandboxPresenceTable.holder, beatAt: sandboxPresenceTable.beatAt })
          .from(sandboxPresenceTable)
          .innerJoin(sandboxTable, eq(sandboxTable.id, sandboxPresenceTable.sandboxId))
          .where(eq(sandboxTable.providerRef, name)),
      );

      yield* recordAgentSandboxBooting(agentId, name, MADE);
      yield* recordAgentSandboxBeat(name, beat, MADE);
      yield* recordAgentSandboxBeat(name, beat, USED);

      expect(yield* beats).toEqual([{ holder: "viewer", beatAt: USED }]);
      yield* releaseAgentSandboxBeat(name, beat);
      expect(yield* beats).toEqual([]);
    }),
  );

  it.effect("outlives its agent as the billing record, still an agent's", () =>
    Effect.gen(function* () {
      const { organizationId, agentId, name } = yield* agentBox;

      yield* recordAgentSandboxBooting(agentId, name, MADE);
      yield* recordAgentSandboxOwner(name, agentId, MADE);
      yield* Effect.flatMap(Database, (db) =>
        db.delete(agentTable).where(eq(agentTable.id, agentId)),
      );

      expect(yield* identityOf(name)).toMatchObject([
        { kind: HOST_SANDBOX_KIND.AGENT, organizationId, agentId: null, state: null },
      ]);
      expect(yield* drift).toEqual([]);
    }),
  );

  it.effect("a deleted workspace takes its cloud sandboxes and leaves its Mac's to clean up", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const host = yield* openHost(userId);
      const agentId = yield* openAgentOnOwnTask(userId, host.organizationId);
      const vm = hostSandboxOn(host, { agentId });
      const builder = `agent-workspace-seed-${randomUUID()}`;

      yield* recordHostSandbox(vm);
      yield* recordAgentSandboxBooting(agentId, vm.name, MADE);
      yield* recordAgentSandboxOwner(vm.name, agentId, MADE);
      yield* recordSandboxOwner({
        sandboxName: builder,
        organizationId: host.organizationId,
        agentId: null,
        userId: null,
        createdAt: MADE,
      });
      expect(yield* identityOf(builder)).toMatchObject([
        { kind: HOST_SANDBOX_KIND.WORKSPACE_SOURCE },
      ]);

      yield* Effect.flatMap(Database, (db) =>
        db.delete(organization).where(eq(organization.id, host.organizationId)),
      );
      yield* markHostSandboxWanted(vm.name, HOST_SANDBOX_STATE.DELETED);

      expect(yield* identityOf(builder)).toEqual([]);
      expect(yield* identityOf(vm.name)).toMatchObject([
        {
          provider: SANDBOX_PROVIDER.HOST,
          organizationId: null,
          agentId: null,
          deviceId: host.deviceId,
          desiredState: HOST_SANDBOX_STATE.DELETED,
        },
      ]);
      expect(yield* drift).toEqual([]);
    }),
  );
});
