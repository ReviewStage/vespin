import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { recordSandboxOwner, sandboxOwnersNamed, seedBuildersSince } from "../sandbox-owners.js";

const FIRST = new Date("2026-11-15T12:00:00Z");
const LATER = new Date("2026-11-15T13:00:00Z");

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

it.layer(getTestDB())("a sandbox's owner", (it) => {
  it.effect("recorded twice keeps its first record", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const [acme, globex] = [yield* openWorkspace(owner), yield* openWorkspace(owner)];
      const sandboxName = `workspace-drive-${randomUUID()}`;
      const first = { sandboxName, organizationId: acme, agentId: null, userId: owner };

      yield* recordSandboxOwner({ ...first, createdAt: FIRST }, SANDBOX_PROVIDER.INSTABOX);
      yield* recordSandboxOwner(
        { ...first, organizationId: globex, createdAt: LATER },
        SANDBOX_PROVIDER.VERCEL,
      );

      assert.deepEqual(
        yield* sandboxOwnersNamed([sandboxName]),
        new Map([[sandboxName, { ...first, createdAt: FIRST }]]),
      );
    }),
  );

  it.effect("is not recorded when its provider cannot be", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);
      const sandboxName = `agent-workspace-seed-${randomUUID()}`;
      yield* db.execute(
        sql`alter table sandbox add constraint provider_unrecordable check (provider <> 'sail') not valid`,
      );

      const recorded = yield* Effect.exit(
        recordSandboxOwner(
          { sandboxName, organizationId, agentId: null, userId: null, createdAt: FIRST },
          SANDBOX_PROVIDER.SAIL,
        ),
      ).pipe(
        Effect.ensuring(
          Effect.orDie(db.execute(sql`alter table sandbox drop constraint provider_unrecordable`)),
        ),
      );

      assert.equal(recorded._tag, "Failure");
      assert.equal((yield* sandboxOwnersNamed([sandboxName])).size, 0);
    }),
  );

  it.effect("outlives the agent it was opened for, and is not then a seed builder", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const acme = yield* openWorkspace(owner);
      const agentId = yield* openAgentOnOwnTask(owner, acme);
      const sandboxName = `agent-sandbox-${randomUUID()}`;

      const record = {
        sandboxName,
        organizationId: acme,
        agentId,
        userId: owner,
        createdAt: FIRST,
      };

      yield* recordSandboxOwner(record, SANDBOX_PROVIDER.VERCEL);
      yield* Effect.flatMap(Database, (db) =>
        db.delete(agentTable).where(eq(agentTable.id, agentId)),
      );

      assert.deepEqual(
        yield* sandboxOwnersNamed([sandboxName]),
        new Map([[sandboxName, { ...record, agentId: null }]]),
      );
      assert.deepEqual(yield* seedBuildersSince(acme, FIRST), []);
    }),
  );

  it.effect(
    "a workspace's seed builders since a time leave out its agents', another's, and older ones",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const [acme, globex] = [yield* openWorkspace(owner), yield* openWorkspace(owner)];
        const agentId = yield* openAgentOnOwnTask(owner, acme);

        const builder = (organizationId: string, createdAt: Date) => ({
          sandboxName: `agent-workspace-seed-${randomUUID()}`,
          organizationId,
          agentId: null,
          userId: null,
          createdAt,
        });

        const current = builder(acme, LATER);

        for (const each of [
          current,
          builder(acme, FIRST),
          builder(globex, LATER),
          { ...builder(acme, LATER), agentId, userId: owner },
        ]) {
          yield* recordSandboxOwner(each, SANDBOX_PROVIDER.INSTABOX);
        }

        assert.deepEqual(yield* seedBuildersSince(acme, LATER), [current]);
      }),
  );
});
