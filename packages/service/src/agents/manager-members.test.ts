import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAutomation } from "@repo/database/models/automation-store";
import { queryManagerChat } from "@repo/database/models/manager-chat-messages";
import { recordAgentSandboxOwner, sandboxOwnersNamed } from "@repo/database/models/sandbox-owners";
import { addTaskBlock } from "@repo/database/models/task-block-store";
import { recordUsageCharges } from "@repo/database/models/usage-charges";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { automation } from "@repo/database/schemas/automation";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { managerMember } from "@repo/database/schemas/manager-member";
import { turns } from "@repo/database/schemas/storage";
import {
  createTask,
  getTestDB,
  joinManager,
  joinWorkspace,
  openAccount,
  openManagerAgent,
  openPrivateManager,
  openTaskAgent,
  openWorkspace,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import { USAGE_KIND } from "@repo/database/usage-vocabulary";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { PRIVATE_WORK } from "@repo/features/billing-wire";
import { INBOX_MESSAGE_AUTHOR, INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { workspaceMemberRemove } from "../accounts/workspace-member-operations.js";
import { billingBreakdown, billingTokens } from "../billing/billing.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { memberOpenAsks, WAITS_ON } from "../inbox/inbox-store.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { fixtureGitHubApp, overNoGitHub } from "../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
} from "../testing/integration-connect.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { turnServers } from "./agent-runtime/servers.js";
import {
  addManagerMemberAsked,
  listManagerMembersAsked,
  managerHandedOverAsked,
  managerMadePrivateAsked,
  managerMadePublicAsked,
  managerServersAllowed,
  managerServersAsked,
  removeManagerMemberAsked,
} from "./manager-members.js";

const services = Layer.mergeAll(
  getTestDB(),
  noNetwork,
  memorySandbox().layer,
  LOCAL_AGENT_ENVIRONMENT,
  integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
  overNoGitHub(fixtureGitHubApp(undefined)),
);

const openTeam = Effect.gen(function* () {
  const owner = yield* openAccount;
  const admin = yield* openAccount;
  const starter = yield* openAccount;
  const teammate = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, admin, WORKSPACE_ROLE.ADMIN);
  yield* joinWorkspace(workspace, starter);
  yield* joinWorkspace(workspace, teammate);

  return { owner, admin, starter, teammate, workspace };
});

const automatedOn = (userId: string, organizationId: string, targetAgentId: string) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) =>
      createAutomation(db, {
        organizationId,
        name: "Runway sweep",
        trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check the runway." },
        guards: AUTOMATION_DEFAULT_GUARDS,
        nextRunAt: null,
        webhookSecretHash: null,
        target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: targetAgentId },
      }),
    ),
    Option.getOrThrow,
  );

const closed = (managerId: string, automationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [agent] = yield* db
      .select({ archivedAt: agentTable.archivedAt })
      .from(agentTable)
      .where(eq(agentTable.id, managerId));

    const [kept] = yield* db
      .select({ enabled: automation.enabled })
      .from(automation)
      .where(eq(automation.id, automationId));

    return { archived: agent?.archivedAt != null, enabled: kept?.enabled };
  });

it.layer(services)("a private Manager's members", (it) => {
  it.effect("are read and changed by its members alone, a workspace admin's ask not found", () =>
    Effect.gen(function* () {
      const { owner, admin, starter, teammate, workspace } = yield* openTeam;
      const manager = yield* openPrivateManager(starter, workspace);

      for (const userId of [owner, admin]) {
        for (const asked of [
          Effect.flip(listManagerMembersAsked(yield* memberDb(userId), manager.id)),
          Effect.flip(addManagerMemberAsked(yield* memberDb(userId), manager.id, userId)),
          Effect.flip(removeManagerMemberAsked(yield* memberDb(userId), manager.id, starter)),
          Effect.flip(managerMadePrivateAsked(yield* memberDb(userId), manager.id)),
        ]) {
          expect(yield* asked).toEqual(HOSTED_REFUSAL.NOT_FOUND);
        }
      }

      expect(yield* addManagerMemberAsked(yield* memberDb(starter), manager.id, teammate)).toEqual({
        agentId: manager.id,
        members: expect.arrayContaining([
          { userId: starter, owner: true },
          { userId: teammate, owner: false },
        ]),
        taskCount: 0,
      });

      for (const userId of [teammate, starter]) {
        expect(
          yield* Effect.flip(
            removeManagerMemberAsked(yield* memberDb(userId), manager.id, starter),
          ),
        ).toEqual(HOSTED_REFUSAL.NOT_PERMITTED);
      }

      expect(
        yield* removeManagerMemberAsked(yield* memberDb(starter), manager.id, teammate),
      ).toEqual({
        agentId: manager.id,
        members: [{ userId: starter, owner: true }],
        taskCount: 0,
      });
    }),
  );

  it.effect("a public Manager is made private by anyone who can open it, and public again", () =>
    Effect.gen(function* () {
      const { admin, starter, teammate, workspace } = yield* openTeam;
      const stranger = yield* openAccount;
      const manager = yield* openManagerAgent(starter, workspace);

      expect(
        yield* Effect.flip(managerMadePrivateAsked(yield* memberDb(stranger), manager.id)),
      ).toEqual(HOSTED_REFUSAL.NOT_FOUND);

      const [queued] = yield* Database.use((db) =>
        db
          .insert(turns)
          .values({
            userId: starter,
            conversationId: manager.conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.QUEUED,
          })
          .returning({ id: turns.id }),
      );

      const db = yield* Database;
      const asked = { userId: starter, organizationId: workspace, agentId: manager.id };

      yield* db.insert(inboxItem).values({
        ...asked,
        addresseeId: admin,
        key: "ship",
        revision: 1,
        version: INBOX_WIRE_VERSION,
        title: "Ship it?",
        needsReply: true,
        status: INBOX_STATUS.OPEN,
        postedAt: new Date(0),
        updatedAt: new Date(0),
      });

      const waitsOn = Effect.map(
        db.select({ userId: WAITS_ON }).from(inboxItem).where(eq(inboxItem.agentId, manager.id)),
        (rows) => rows.map(({ userId }) => userId),
      );

      expect(yield* waitsOn).toEqual([admin]);

      const made = yield* managerMadePrivateAsked(yield* memberDb(teammate), manager.id);
      expect(yield* waitsOn).toEqual([starter]);

      const standing = Database.use((db) =>
        db
          .select({ status: turns.status })
          .from(turns)
          .where(eq(turns.id, queued?.id ?? "")),
      );

      expect(yield* standing).toEqual([{ status: TURN_STATUS.QUEUED }]);
      expect(made.members).toHaveLength(2);
      expect(made.members).toEqual(
        expect.arrayContaining([
          { userId: starter, owner: true },
          { userId: teammate, owner: false },
        ]),
      );

      for (const asked of [
        listManagerMembersAsked(yield* memberDb(admin), manager.id),
        managerMadePublicAsked(yield* memberDb(admin), manager.id),
      ]) {
        expect(yield* Effect.flip(asked)).toEqual(HOSTED_REFUSAL.NOT_FOUND);
      }

      expect(
        (yield* managerMadePublicAsked(yield* memberDb(teammate), manager.id)).members,
      ).toEqual([
        { userId: starter, owner: true },
        { userId: teammate, owner: false },
      ]);
      expect(yield* waitsOn).toEqual([admin]);
      expect(yield* standing).toEqual([{ status: TURN_STATUS.QUEUED }]);
      expect(
        yield* Effect.flip(removeManagerMemberAsked(yield* memberDb(starter), manager.id, starter)),
      ).toEqual(HOSTED_REFUSAL.NOT_PERMITTED);
      expect(yield* listManagerMembersAsked(yield* memberDb(admin), manager.id)).toMatchObject({
        agentId: manager.id,
      });
    }),
  );

  it.effect("an open ask never names a private task it blocks to someone who can't open it", () =>
    Effect.gen(function* () {
      const { admin, starter, workspace } = yield* openTeam;
      const manager = yield* openManagerAgent(starter, workspace);
      const open = yield* createTask(starter, { organizationId: workspace, name: "Open" });

      const hidden = yield* createTask(starter, {
        organizationId: workspace,
        name: "Hidden",
        managerAgentId: manager.id,
      });

      yield* addTaskBlock(yield* memberDb(starter), {
        blockedTaskId: hidden.id,
        blockerTaskId: open.id,
      });
      const agentId = yield* openTaskAgent(starter, workspace, open.id);

      const db = yield* Database;

      const [item] = yield* db
        .insert(inboxItem)
        .values({
          userId: starter,
          organizationId: workspace,
          taskId: open.id,
          agentId,
          addresseeId: admin,
          key: "ship",
          revision: 1,
          version: INBOX_WIRE_VERSION,
          title: "Ship it?",
          needsReply: true,
          status: INBOX_STATUS.OPEN,
          postedAt: new Date(0),
          updatedAt: new Date(0),
        })
        .returning({ id: inboxItem.id });

      const itemId = item?.id ?? "";

      const [ask] = yield* db
        .insert(inboxMessage)
        .values({
          itemId,
          author: INBOX_MESSAGE_AUTHOR.AGENT,

          text: "Ship it?",
          createdAt: new Date(0),
        })
        .returning({ id: inboxMessage.id });

      yield* db
        .update(inboxItem)
        .set({ openAskMessageId: ask?.id ?? null })
        .where(eq(inboxItem.id, itemId));

      const named = (userId: string) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (db) => memberOpenAsks(db, workspace)),
          (asks) => asks.map(({ blocks }) => blocks.map(({ name }) => name)),
        );

      expect(yield* named(admin)).toEqual([["Hidden"]]);
      yield* managerMadePrivateAsked(yield* memberDb(starter), manager.id);
      expect(yield* named(admin)).toEqual([[]]);
      expect(yield* named(starter)).toEqual([["Hidden"]]);
    }),
  );

  it.effect("only its owner hands it over, to someone on its list", () =>
    Effect.gen(function* () {
      const { admin, starter, teammate, workspace } = yield* openTeam;
      const manager = yield* openManagerAgent(starter, workspace);

      expect(
        yield* Effect.flip(managerHandedOverAsked(yield* memberDb(starter), manager.id, teammate)),
      ).toEqual(HOSTED_REFUSAL.NOT_FOUND);
      yield* addManagerMemberAsked(yield* memberDb(admin), manager.id, teammate);
      expect(
        yield* Effect.flip(managerHandedOverAsked(yield* memberDb(admin), manager.id, teammate)),
      ).toEqual(HOSTED_REFUSAL.NOT_PERMITTED);
      expect(
        (yield* managerHandedOverAsked(yield* memberDb(starter), manager.id, teammate)).members,
      ).toEqual([
        { userId: teammate, owner: true },
        { userId: starter, owner: false },
      ]);
    }),
  );

  it.effect("an owner who leaves the workspace hands it on, and its chat names the new owner", () =>
    Effect.gen(function* () {
      const { owner, starter, teammate, workspace } = yield* openTeam;
      const db = yield* Database;
      yield* db.update(user).set({ name: "Ada" }).where(eq(user.id, starter));
      yield* db.update(user).set({ name: "Grace" }).where(eq(user.id, teammate));
      const manager = yield* openPrivateManager(starter, workspace);
      yield* joinManager(manager.id, teammate);
      const kept = yield* automatedOn(teammate, workspace, manager.id);

      yield* workspaceMemberRemove(yield* memberDb(owner), workspace, starter);

      expect(
        (yield* listManagerMembersAsked(yield* memberDb(teammate), manager.id)).members,
      ).toEqual([{ userId: teammate, owner: true }]);
      const said = yield* queryManagerChat(yield* memberDb(teammate), manager.id, { limit: 10 });
      expect(said.map(({ text }) => text)).toEqual([
        "Ada left, so Grace now owns this Manager, and it runs on their subscriptions and API keys.",
      ]);
      expect(yield* closed(manager.id, kept.id)).toEqual({ archived: false, enabled: true });
    }),
  );

  it.effect(
    "is paid for by its owner, and by its longest-standing member once its owner leaves",
    () =>
      Effect.gen(function* () {
        const { owner, starter, teammate, workspace } = yield* openTeam;
        const later = yield* openAccount;
        yield* joinWorkspace(workspace, later);
        const db = yield* Database;
        const manager = yield* openPrivateManager(starter, workspace);
        yield* joinManager(manager.id, later);
        yield* joinManager(manager.id, teammate);
        yield* db
          .update(managerMember)
          .set({ addedAt: new Date("2026-10-01T00:00:00Z") })
          .where(eq(managerMember.userId, teammate));

        const sandboxCharged = Effect.fnUntraced(function* (stoppedAt: string) {
          const sandboxName = `agent-sandbox-${randomUUID()}`;
          const at = Date.parse(stoppedAt);
          yield* recordAgentSandboxOwner(sandboxName, manager.id, new Date(at));
          const paidBy = (yield* sandboxOwnersNamed([sandboxName])).get(sandboxName);
          assert(paidBy !== undefined);
          yield* recordUsageCharges([
            {
              organizationId: paidBy.organizationId,
              userId: paidBy.userId,
              kind: USAGE_KIND.SANDBOX_SESSION,
              sourceId: `sbx_${randomUUID()}`,
              occurredAt: new Date(at),
              amountMicroUsd: 2_827,
              figures: { sandboxName, billedMinutes: 1, durationMs: 60_000 },
            },
          ]);
        });

        const turnRan = Effect.fnUntraced(function* (settledAt: string) {
          const at = new Date(settledAt);

          const [agent] = yield* db
            .select({ userId: agentTable.userId, conversationId: agentTable.conversationId })
            .from(agentTable)
            .where(eq(agentTable.id, manager.id));

          yield* db.insert(turns).values({
            userId: agent?.userId ?? "",
            conversationId: manager.conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.SETTLED,
            model: "anthropic/priced",
            usage: { inputTokens: 10, outputTokens: 1, cachedInputTokens: 0, reasoningTokens: 0 },
            queuedAt: at,
            startedAt: at,
            settledAt: at,
          });
        });

        const paidBy = Effect.fnUntraced(function* (month: string) {
          const reader = yield* memberDb(owner);

          const tokens = yield* billingTokens(reader, workspace, { month }).pipe(
            Effect.provide(modelCatalogOf([])),
          );

          const { agents } = yield* billingBreakdown(reader, workspace, month);

          return {
            turns: tokens.rows.map((row) => row.userId),
            sandboxes: tokens.sandboxDays?.map((row) => row.userId),
            rolledUp: agents.map((row) => [row.title, row.userId]),
          };
        });

        yield* sandboxCharged("2026-11-10T00:00:00Z");
        yield* turnRan("2026-11-10T00:00:00Z");
        expect(yield* paidBy("2026-11")).toEqual({
          turns: [starter],
          sandboxes: [starter],
          rolledUp: [[PRIVATE_WORK, starter]],
        });

        yield* workspaceMemberRemove(yield* memberDb(owner), workspace, starter);

        expect(
          (yield* listManagerMembersAsked(yield* memberDb(later), manager.id)).members,
        ).toEqual([
          { userId: teammate, owner: true },
          { userId: later, owner: false },
        ]);

        yield* sandboxCharged("2026-12-10T00:00:00Z");
        yield* turnRan("2026-12-10T00:00:00Z");
        expect(yield* paidBy("2026-12")).toEqual({
          turns: [teammate],
          sandboxes: [teammate],
          rolledUp: [[PRIVATE_WORK, teammate]],
        });
        expect(yield* paidBy("2026-11")).toMatchObject({
          sandboxes: [starter],
          rolledUp: [[PRIVATE_WORK, starter]],
        });
      }),
  );

  it.effect(
    "its last member leaving the workspace leaves it archived with its automations off",
    () =>
      Effect.gen(function* () {
        const { owner, starter, workspace } = yield* openTeam;
        const stranded = yield* openPrivateManager(starter, workspace);
        const onStranded = yield* automatedOn(starter, workspace, stranded.id);

        expect(yield* closed(stranded.id, onStranded.id)).toEqual({
          archived: false,
          enabled: true,
        });

        yield* workspaceMemberRemove(yield* memberDb(owner), workspace, starter);
        expect(yield* closed(stranded.id, onStranded.id)).toEqual({
          archived: true,
          enabled: false,
        });
      }),
  );

  it.effect(
    "a last member whose Manager cannot be archived stays in the workspace, and a retry removes them",
    () =>
      Effect.gen(function* () {
        const { owner, starter, workspace } = yield* openTeam;
        const manager = yield* openPrivateManager(starter, workspace);
        const kept = yield* automatedOn(starter, workspace, manager.id);
        const sql = yield* SqlClient.SqlClient;
        yield* sql`create function refuse_archive() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`;
        yield* sql`create trigger refuse_archive before update of archived_at on agent for each row execute function refuse_archive()`;

        yield* Effect.flip(workspaceMemberRemove(yield* memberDb(owner), workspace, starter));
        yield* sql`drop function refuse_archive cascade`;

        expect(
          (yield* listManagerMembersAsked(yield* memberDb(starter), manager.id)).members,
        ).toEqual([{ userId: starter, owner: true }]);

        yield* workspaceMemberRemove(yield* memberDb(owner), workspace, starter);
        expect(yield* closed(manager.id, kept.id)).toEqual({ archived: true, enabled: false });
      }),
  );
});

const connected = (
  organizationId: string,
  userId: string,
  provider: (typeof INTEGRATION_PROVIDER)[keyof typeof INTEGRATION_PROVIDER],
) =>
  Effect.gen(function* () {
    const holder = { organizationId, userId };
    const state = `${provider}-${userId}`;
    yield* beginIntegrationSignIn(holder, firstIntegrationAccount(userId, provider), state);
    yield* completeIntegrationSignIn(holder, provider, state);
  });

it.layer(services)("a Manager's connections", (it) => {
  it.effect("are all of its owner's until its owner, and nobody else, chooses", () =>
    Effect.gen(function* () {
      const { owner, starter, teammate, workspace } = yield* openTeam;
      const manager = yield* openManagerAgent(starter, workspace);

      const read = (userId: string) =>
        Effect.map(
          Effect.flatMap(memberDb(userId), (db) => managerServersAsked(db, manager.id)),
          ({ allowedServers }) => allowedServers.toSorted(),
        );

      yield* connected(workspace, teammate, INTEGRATION_PROVIDER.SENTRY);
      yield* connected(workspace, starter, INTEGRATION_PROVIDER.LINEAR);
      expect(yield* read(teammate)).toEqual(["linear"]);
      yield* connected(workspace, starter, INTEGRATION_PROVIDER.NOTION);
      expect(yield* read(teammate)).toEqual(["linear", "notion"]);

      for (const userId of [owner, teammate]) {
        expect(
          yield* Effect.flip(managerServersAllowed(yield* memberDb(userId), manager.id, [])),
        ).toEqual(HOSTED_REFUSAL.NOT_PERMITTED);
      }

      yield* managerServersAllowed(yield* memberDb(starter), manager.id, ["notion"]);
      yield* connected(workspace, starter, INTEGRATION_PROVIDER.SENTRY);
      expect(yield* read(teammate)).toEqual(["notion"]);

      yield* managerServersAllowed(yield* memberDb(starter), manager.id, []);
      expect(yield* read(starter)).toEqual([]);
    }),
  );

  it.effect(
    "are handed to its turns alike public and private: every one of its owner's, later ones included, or those chosen",
    () =>
      Effect.gen(function* () {
        const { admin, starter, teammate, workspace } = yield* openTeam;
        const unchosen = yield* openManagerAgent(starter, workspace);
        const chosen = yield* openManagerAgent(starter, workspace);
        yield* connected(workspace, teammate, INTEGRATION_PROVIDER.SENTRY);
        yield* connected(workspace, starter, INTEGRATION_PROVIDER.NOTION);
        yield* managerServersAllowed(yield* memberDb(starter), chosen.id, ["notion"]);

        const standingFor = (caller: string, { conversationId }: typeof chosen) =>
          turnServers({
            caller,
            target: { userId: starter, conversationId },
            runtimeSessionId: undefined,
            timeZone: undefined,
          });

        const handedTo = (manager: typeof chosen) =>
          Effect.gen(function* () {
            const { allowedServers } = yield* managerServersAsked(
              yield* memberDb(starter),
              manager.id,
            );

            const standing = yield* standingFor(starter, manager);

            const handed = standing.connections.map((each) => each.connectionName);

            expect(handed.toSorted()).toEqual(allowedServers.toSorted());

            return handed.toSorted();
          });

        for (const { id } of [unchosen, chosen])
          yield* managerMadePrivateAsked(yield* memberDb(teammate), id);

        yield* connected(workspace, starter, INTEGRATION_PROVIDER.LINEAR);
        expect(yield* handedTo(unchosen)).toEqual(["linear", "notion"]);
        expect(yield* handedTo(chosen)).toEqual(["notion"]);
        expect(yield* standingFor(admin, unchosen)).toEqual({
          connections: [],
          customServers: [],
          unconnected: [],
        });

        for (const { id } of [unchosen, chosen])
          yield* managerMadePublicAsked(yield* memberDb(teammate), id);

        expect(yield* handedTo(unchosen)).toEqual(["linear", "notion"]);
        expect(yield* handedTo(chosen)).toEqual(["notion"]);
      }),
  );
});
