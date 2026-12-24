import { it } from "@effect/vitest";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { personalWorkspace } from "../../schemas/personal-workspace.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "../../testing/index.js";
import { homeWorkspaceOf } from "../home-workspace.js";
import { listProviderKeyRows, saveProviderKey } from "../provider-key-store.js";
import { updateTask } from "../task-store.js";

const MIGRATION = "20261223040159_workspace_provider_keys";

const CLEARS = 'UPDATE "agent" a SET "subscription_id" = NULL';

const sealed = (sealedKey: string) => ({ keyVersion: 1, sealedDataKey: "wrap", sealedKey });

const agentAt = (userId: string, workspaceId: string, createdAt: Date) =>
  Effect.gen(function* () {
    const id = yield* openAgentOnOwnTask(userId, workspaceId);
    yield* Database.use((db) =>
      db.update(agentTable).set({ createdAt }).where(eq(agentTable.id, id)),
    );

    return id;
  });

const subscriptionOf = (agentId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ subscriptionId: agentTable.subscriptionId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    ),
    ([row]) => row?.subscriptionId,
  );

const pointAt = (agentId: string, subscriptionId: string) =>
  Database.use((db) =>
    db.update(agentTable).set({ subscriptionId }).where(eq(agentTable.id, agentId)),
  );

it.layer(getTestDB())("a member's home workspace", (it) => {
  it.effect("is the workspace where they last started an agent", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const [earlier, latest] = [yield* openWorkspace(userId), yield* openWorkspace(userId)];
      yield* openWorkspace(userId);
      yield* agentAt(userId, latest, new Date(2_000));
      yield* agentAt(userId, earlier, new Date(1_000));

      expect(yield* homeWorkspaceOf(userId)).toBe(latest);
    }),
  );

  it.effect("without agents, is a shared workspace before their personal one", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const personal = yield* openWorkspace(userId);
      yield* Database.use((db) =>
        db
          .insert(personalWorkspace)
          .values({ userId, organizationId: personal, createdAt: new Date(0) }),
      );
      const shared = yield* openWorkspace(userId);

      expect(yield* homeWorkspaceOf(userId)).toBe(shared);
      expect(yield* homeWorkspaceOf(yield* openAccount)).toBeUndefined();
    }),
  );

  it.effect(
    "the migration keeps every key in the member's home alone, and clears agents in other workspaces that used one",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const statements = yield* migrationStatements(MIGRATION);

        const clearing = statements.filter((statement) => statement.startsWith(CLEARS));

        expect(clearing).toHaveLength(1);

        const userId = yield* openAccount;
        const home = yield* openWorkspace(userId);
        const other = yield* openWorkspace(userId);
        const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
        const { API_KEY, CLAUDE_SETUP_TOKEN } = PROVIDER_KEY_KIND;

        const key = yield* saveProviderKey({
          userId,
          workspaceId: home,
          provider: ANTHROPIC,
          kind: API_KEY,
          sealed: sealed("key"),
          hint: "…k",
          fastAccess: null,
          now: new Date(1),
        });

        const plan = yield* saveProviderKey({
          userId,
          workspaceId: home,
          provider: ANTHROPIC,
          kind: CLAUDE_SETUP_TOKEN,
          sealed: sealed("plan"),
          hint: "…p",
          fastAccess: null,
          now: new Date(1),
        });

        const onKeyElsewhere = yield* agentAt(userId, other, new Date(1_000));
        const onPlanElsewhere = yield* agentAt(userId, other, new Date(1_000));
        const onPlanHome = yield* agentAt(userId, home, new Date(2_000));
        yield* pointAt(onKeyElsewhere, key);
        yield* pointAt(onPlanElsewhere, plan);
        yield* pointAt(onPlanHome, plan);

        yield* Effect.forEach(clearing, (statement) => client.unsafe(statement));

        expect(yield* listProviderKeyRows(userId, other, API_KEY)).toEqual([]);
        expect(yield* listProviderKeyRows(userId, other, CLAUDE_SETUP_TOKEN)).toEqual([]);
        expect((yield* listProviderKeyRows(userId, home, API_KEY)).map((row) => row.id)).toEqual([
          key,
        ]);
        expect(yield* subscriptionOf(onKeyElsewhere)).toBeNull();
        expect(yield* subscriptionOf(onPlanElsewhere)).toBeNull();
        expect(yield* subscriptionOf(onPlanHome)).toBe(plan);
      }),
  );
  it.effect(
    "a key inserted without a workspace, as the deployment before this one writes, lands in the member's home",
    () =>
      Effect.gen(function* () {
        const client = yield* SqlClient.SqlClient;
        const userId = yield* openAccount;
        const home = yield* openWorkspace(userId);
        const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
        const { API_KEY } = PROVIDER_KEY_KIND;
        yield* client`insert into account_provider_key (user_id, provider, kind, key_version, sealed_data_key, sealed_key, hint, status, status_at, created_at) values (${userId}, ${ANTHROPIC}, ${API_KEY}, 1, 'wrap', 'legacy', '…l', ${PROVIDER_KEY_STATUS.UNVERIFIED}, now(), now())`;

        const rows = yield* listProviderKeyRows(userId, home, API_KEY);
        expect(rows.map((row) => row.sealedKey)).toEqual(["legacy"]);
      }),
  );
  it.effect(
    "an agent whose task moves to another workspace drops the login it used in the one it left",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const [from, to] = [yield* openWorkspace(userId), yield* openWorkspace(userId)];
        const agentId = yield* agentAt(userId, from, new Date(1_000));

        const plan = yield* saveProviderKey({
          userId,
          workspaceId: from,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
          sealed: sealed("plan"),
          hint: "…p",
          fastAccess: null,
          now: new Date(1),
        });

        yield* pointAt(agentId, plan);

        const [placed] = yield* Database.use((db) =>
          db
            .select({ taskId: agentTable.taskId })
            .from(agentTable)
            .where(eq(agentTable.id, agentId)),
        );

        yield* updateTask(userId, placed?.taskId ?? "", { organizationId: to });

        expect(yield* subscriptionOf(agentId)).toBeNull();
      }),
  );
});
