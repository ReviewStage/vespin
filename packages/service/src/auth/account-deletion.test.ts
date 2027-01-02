import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  GITHUB_ACCOUNT_TYPE,
  GITHUB_INSTALLATION_STATUS,
} from "@repo/database/github-installation-vocabulary";
import { markAgentRead } from "@repo/database/models/agent-chat-reads";
import { queueDeviceAgentLine } from "@repo/database/models/device-agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { recordGitHubApprovalRequest } from "@repo/database/models/github-approval-request-store";
import {
  forgetHeldPushes,
  holdPush,
  takeAbsentHoldsOf,
} from "@repo/database/models/held-push-store";
import { listDuePhones, readLiveActivityState } from "@repo/database/models/live-activity-state";
import {
  LIVE_ACTIVITY_TOKEN,
  listLiveActivityPhones,
  registerLiveActivityToken,
} from "@repo/database/models/live-activity-store";
import {
  keepMacAppIcon,
  MAC_APP_ICON_STANDING,
  readMacAppIcon,
} from "@repo/database/models/mac-app-icon-store";
import { queryManagerChat } from "@repo/database/models/manager-chat-messages";
import { readLastActive, stampPresence } from "@repo/database/models/presence-store";
import { registerPushDevice } from "@repo/database/models/push-device-store";
import {
  markTargetRead,
  markTargetUnread,
  readReadState,
  readReadStates,
} from "@repo/database/models/read-state";
import { dueSandboxReleaseTombstones } from "@repo/database/models/sandbox-release-tombstones";
import { recordScriptRun } from "@repo/database/models/workspace-sandbox-script-run-store";
import { workspaceSeams } from "@repo/database/models/workspace-seams";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { attachment, descriptionCommentThread } from "@repo/database/schemas/attachment";
import { member, organization as organizationTable, user } from "@repo/database/schemas/auth";
import { automation } from "@repo/database/schemas/automation";
import { follower } from "@repo/database/schemas/follower";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import { readState } from "@repo/database/schemas/read-state";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { userPin } from "@repo/database/schemas/user-pin";
import { FOLLOWER_TARGET, INBOX_ATTACHMENT_KIND } from "@repo/database/storage-vocabulary";
import {
  createTask,
  DEVICE_LAYOUT,
  joinManager,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openInboxItem,
  openManagerAgent,
  openMigratedPglite,
  openPrivateManager,
  openPrivateTask,
  openRunningTurn,
  openTaskAgent,
  sqlClientOverPglite,
} from "@repo/database/testing";
import { testRedis } from "@repo/database/testing/redis";
import { USER_PIN_TARGET } from "@repo/database/user-pin-vocabulary";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import {
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { DEVICE_AGENT_LINE_KIND, DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { CLOUD_SETUP_SCRIPT } from "@repo/features/workspace-sandbox-setup-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, TURN_STATUS, type WireRecord } from "@repo/wire";
import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { Effect, Layer, Option, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { afterAccountDeletion } from "../accounts/account-deletion.js";
import { accountDeletionSteps, workspaceDeletionSteps } from "../accounts/deletion-hooks.js";
import { nameBeforeRecorded, SESSION_TAG } from "../agents/agent-sandbox-open.js";
import { ownDriveOf, workspaceDrivesOf } from "../agents/drive-era.js";
import { AutomationCadence } from "../automations/automation-cadence.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { accountDeletionTestServices } from "../testing/account-deletion-services.js";
import { authApp } from "./auth-app.js";
import { authDatabaseAdapter } from "./auth-database.js";
import {
  accountDeletion,
  DISABLED_AUTH_PATHS,
  ORGANIZATION_OPTIONS,
  type OrganizationDeletionApi,
  workspaceDeletion,
} from "./auth-policy.js";

const BASE_URL = "http://127.0.0.1";

const decodeSignedUp = Schema.decodeUnknownSync(
  Schema.Struct({ user: Schema.Struct({ id: Schema.String }) }),
);

const openAuthRoute = (client: Awaited<ReturnType<typeof openMigratedPglite>>) =>
  Effect.gen(function* () {
    const auth = betterAuth({
      database: authDatabaseAdapter(drizzle({ client })),
      baseURL: BASE_URL,
      secret: "account-deletion-test-secret-of-enough-length",
      emailAndPassword: { enabled: true },
      disabledPaths: [...DISABLED_AUTH_PATHS],
      user: {
        deleteUser: accountDeletion((): OrganizationDeletionApi => auth.api, accountDeletionSteps),
      },
      plugins: [
        organization({
          ...ORGANIZATION_OPTIONS,
          organizationHooks: workspaceDeletion(workspaceDeletionSteps),
        }),
      ],
    });

    const sandboxes = memorySandbox();

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Redis, yield* Redis),
      Layer.succeed(Database, yield* Database),
      accountDeletionTestServices,
      sandboxes.layer,
      Layer.succeed(AutomationCadence, {
        keep: () => Effect.void,
        forget: () => Effect.void,
        publish: () => Effect.void,
        fireDue: Effect.succeed(0),
      }),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      authApp((request) => auth.handler(request), workspaceSeams(auth.api)).pipe(
        HttpRouter.provideRequest(services),
      ),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => dispose()));

    const post = (path: string, body: WireRecord, cookie?: string) =>
      Effect.promise(() =>
        handler(
          new Request(`${BASE_URL}/api/auth/${path}`, {
            method: "POST",
            headers: {
              origin: BASE_URL,
              "content-type": "application/json",
              ...(cookie === undefined ? undefined : { cookie }),
            },
            body: JSON.stringify(body),
          }),
        ),
      );

    const signUp = (name: string) =>
      Effect.gen(function* () {
        const answered = yield* post("sign-up/email", {
          name,
          email: `${name}@example.com`,
          password: "a-password-long-enough",
        });

        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);

        const cookie = answered.headers
          .getSetCookie()
          .map((line) => line.split(";")[0])
          .join("; ");

        const { id } = decodeSignedUp(yield* Effect.promise(() => answered.json())).user;

        return { id, cookie };
      });

    return { auth, post, signUp, sandboxes };
  });

const taskMarks = (userId: string, taskIds: readonly string[]) =>
  Effect.gen(function* () {
    const db = yield* memberDb(userId);
    const targets = taskIds.map((id) => ({ kind: READ_STATE_TARGET.TASK, id }));

    return {
      mark: Effect.forEach(targets, (target) => markTargetUnread(db, target), { discard: true }),
      read: Effect.map(readReadStates(db, targets), (marks) =>
        marks.map(({ markedUnread }) => markedUnread),
      ),
    };
  });

const openWorkspaces = (
  route: Effect.Success<ReturnType<typeof openAuthRoute>>,
  ada: string,
  grace: string,
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const solo = yield* Effect.promise(() =>
      route.auth.api.createOrganization({ body: { name: "Ada", slug: "ada", userId: ada } }),
    );

    const shared = yield* Effect.promise(() =>
      route.auth.api.createOrganization({ body: { name: "Acme", slug: "acme", userId: ada } }),
    );

    assert.ok(solo && shared);
    yield* Effect.promise(() =>
      route.auth.api.addMember({
        body: { userId: grace, organizationId: shared.id, role: "member" },
      }),
    );
    const now = new Date("2099-01-01T00:00:00.000Z");
    yield* db.insert(githubInstallation).values({
      installationId: 4_200,
      organizationId: solo.id,
      accountId: 4_201,
      accountLogin: "ada",
      accountType: GITHUB_ACCOUNT_TYPE.ORGANIZATION,
      status: GITHUB_INSTALLATION_STATUS.ACTIVE,
      createdAt: now,
      updatedAt: now,
    });
    const agentId = yield* openAgentOnOwnTask(grace, solo.id);

    const [agent] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    assert.ok(agent);
    yield* db
      .update(conversations)
      .set({ runtimeSessionId: "session-of-grace" })
      .where(eq(conversations.id, agent.conversationId));
    yield* db
      .update(agentTable)
      .set({ repository: "acme/relay" })
      .where(eq(agentTable.id, agentId));
    route.sandboxes.stand({
      name: "sandbox-of-grace",
      tags: { [SESSION_TAG]: "session-of-grace" },
    });
    const mac = "00000000-0000-4000-8000-00000000000a";
    yield* registerDevice(grace, {
      id: mac,
      name: "Studio",
      ...DEVICE_LAYOUT,
      capabilities: [DEVICE_CAPABILITY.DISCARD],
    });
    const local = yield* openAgentOnOwnTask(grace, solo.id);
    yield* db
      .update(agentTable)
      .set({ machine: AGENT_MACHINE.DEVICE, deviceId: mac, repository: "acme/relay" })
      .where(eq(agentTable.id, local));
    assert.ok(
      Option.isSome(
        yield* queueDeviceAgentLine(grace, {
          agentId: local,
          kind: DEVICE_AGENT_LINE_KIND.STOP,
          payload: {},
        }),
      ),
    );

    yield* db.insert(automation).values({
      userId: grace,
      organizationId: solo.id,
      name: "Every morning",
      enabled: true,
      triggerKind: AUTOMATION_TRIGGER.SCHEDULE,
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage the issues" },
      guards: AUTOMATION_DEFAULT_GUARDS,
    });

    yield* db.insert(automation).values({
      userId: ada,
      organizationId: shared.id,
      name: "Every evening",
      enabled: true,
      triggerKind: AUTOMATION_TRIGGER.SCHEDULE,
      trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 18 * * *", timezone: "UTC" },
      action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Summarize the day" },
      guards: AUTOMATION_DEFAULT_GUARDS,
    });

    const sharedTask = yield* createTask(ada, { organizationId: shared.id, name: "Invitations" });
    const sharedAgent = yield* openTaskAgent(grace, shared.id, sharedTask.id);

    const markedItem = (userId: string, organizationId: string, onAgent: string) =>
      Effect.gen(function* () {
        const id = yield* openInboxItem(userId, organizationId, null, onAgent, false);

        yield* markTargetRead(
          yield* memberDb(grace),
          { kind: READ_STATE_TARGET.INBOX_ITEM, id },
          now,
        );

        return id;
      });

    const items = {
      inSolo: yield* markedItem(grace, solo.id, agentId),
      ofAda: yield* markedItem(ada, shared.id, sharedAgent),
      ofGrace: yield* markedItem(grace, shared.id, sharedAgent),
    };

    return { solo: solo.id, shared: shared.id, agentId, items };
  });

it.effect(
  "the organization plugin's own delete stays shut over HTTP, so a workspace is deleted only with its last member's account",
  () =>
    Effect.gen(function* () {
      const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
        Effect.promise(() => opened.close()),
      );

      yield* Effect.gen(function* () {
        const db = yield* Database;
        const route = yield* openAuthRoute(client);
        const ada = yield* route.signUp("ada");
        const grace = yield* route.signUp("grace");
        const { solo } = yield* openWorkspaces(route, ada.id, grace.id);

        const refused = yield* route.post(
          "organization/delete",
          { organizationId: solo },
          ada.cookie,
        );

        assert.equal(refused.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.equal(
          (yield* db
            .select({ id: organizationTable.id })
            .from(organizationTable)
            .where(eq(organizationTable.id, solo))).length,
          1,
        );
      }).pipe(Effect.provide(Layer.merge(sqlClientOverPglite(client), testRedis)), Effect.scoped);
    }),
);

it.effect(
  "deleting an account clears the followers left in the workspace it alone belongs to, and keeps a shared workspace's",
  () =>
    Effect.gen(function* () {
      const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
        Effect.promise(() => opened.close()),
      );

      yield* Effect.gen(function* () {
        const db = yield* Database;
        const route = yield* openAuthRoute(client);
        const ada = yield* route.signUp("ada");
        const grace = yield* route.signUp("grace");
        const { shared, agentId } = yield* openWorkspaces(route, ada.id, grace.id);

        yield* db
          .insert(follower)
          .values({ targetKind: FOLLOWER_TARGET.AGENT, targetId: agentId, userId: grace.id });

        const { id: kept } = yield* createTask(grace.id, {
          organizationId: shared,
          name: "Billing",
        });

        const deleted = yield* route.post("delete-user", {}, ada.cookie);

        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(
          yield* db.select({ id: follower.targetId, userId: follower.userId }).from(follower),
          [{ id: kept, userId: grace.id }],
        );
      }).pipe(Effect.provide(Layer.merge(sqlClientOverPglite(client), testRedis)), Effect.scoped);
    }),
);

it.effect(
  "deleting an account deletes the workspace it alone belongs to with its script runs, every mark of its agents, every drive it left, its own, its repositories', and its agents' sandboxes', and the view choices others kept in it, and keeps a shared workspace's",
  () =>
    Effect.gen(function* () {
      const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
        Effect.promise(() => opened.close()),
      );

      yield* Effect.gen(function* () {
        const db = yield* Database;
        const route = yield* openAuthRoute(client);
        const ada = yield* route.signUp("ada");
        const grace = yield* route.signUp("grace");
        const { solo, shared, agentId, items } = yield* openWorkspaces(route, ada.id, grace.id);

        const kept = {
          sort: { id: "choice", value: "name", updatedAt: "2099-01-01T00:00:00.000Z" },
        };

        yield* db
          .update(user)
          .set({ preferences: { viewChoices: { workspaces: { [solo]: kept, [shared]: kept } } } })
          .where(eq(user.id, grace.id));
        yield* db.insert(agentSessionSandboxTable).values({
          sessionId: "session-of-grace",
          agentId,
          provider: SANDBOX_PROVIDER.VERCEL,
          namespace: "",
          instanceId: "sandbox-of-grace",
          recordedAt: new Date("2099-01-01T00:00:00.000Z"),
        });

        const keptAgent = yield* openAgentOnOwnTask(grace.id, shared);
        const reader = yield* memberDb(grace.id);
        yield* markAgentRead(reader, agentId, new Date("2099-01-01T00:00:00.000Z"));
        yield* markAgentRead(reader, keptAgent, new Date("2099-01-01T00:00:00.000Z"));

        const left = [
          ...workspaceDrivesOf("", solo, ["acme/relay"]),
          ownDriveOf("sandbox-of-grace"),
          ownDriveOf(nameBeforeRecorded("session-of-grace")),
        ];

        yield* db.insert(userPin).values({
          userId: grace.id,
          targetKind: USER_PIN_TARGET.AGENT,
          targetId: agentId,
          pinnedAt: new Date(0),
        });

        const soloTask = yield* createTask(ada.id, { organizationId: solo, name: "Alone" });
        const sharedTask = yield* createTask(ada.id, { organizationId: shared, name: "Shared" });
        const marks = yield* taskMarks(grace.id, [soloTask.id, sharedTask.id]);
        yield* marks.mark;

        const [sharedDrive] = workspaceDrivesOf("", shared, []);
        assert.ok(sharedDrive !== undefined);

        for (const drive of [...left, sharedDrive]) route.sandboxes.state.volumes.add(drive);

        const thread = {
          kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
          agentId,
          threadId: "release",
        };

        yield* markTargetUnread(reader, thread);

        for (const organizationId of [solo, shared]) {
          yield* recordScriptRun({
            organizationId,
            agentId,
            script: CLOUD_SETUP_SCRIPT.INSTALL,
            repository: null,
            exitCode: 0,
            ranAt: new Date(0),
          });
        }

        const deleted = yield* route.post("delete-user", {}, ada.cookie);

        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK);
        assert.equal((yield* readReadState(reader, thread)).markedUnread, false);
        assert.deepEqual(route.sandboxes.state.deletedVolumes.toSorted(), left.toSorted());
        assert.deepEqual([...route.sandboxes.state.volumes], [sharedDrive]);
        assert.deepEqual(
          yield* db.select().from(userPin).where(eq(userPin.userId, grace.id)),
          [],
          "a teammate's pin of the deleted workspace's agent",
        );
        assert.deepEqual(
          yield* db
            .select({ preferences: user.preferences })
            .from(user)
            .where(eq(user.id, grace.id)),
          [{ preferences: { viewChoices: { workspaces: { [shared]: kept } } } }],
        );
        assert.deepEqual(yield* marks.read, [false, true]);
        assert.deepEqual(
          yield* db
            .select({ id: readState.targetId })
            .from(readState)
            .where(eq(readState.targetKind, READ_STATE_TARGET.AGENT)),
          [{ id: keptAgent }],
        );
        assert.deepEqual(
          yield* db
            .select({ id: readState.targetId })
            .from(readState)
            .where(inArray(readState.targetId, Object.values(items))),
          [{ id: items.ofGrace }],
          "the marks on every item deleted with the account or its workspace are gone",
        );
        const redis = yield* Redis;
        assert.deepEqual(yield* redis.use((client) => client.keys("workspace-script-runs:*")), [
          `workspace-script-runs:${shared}`,
        ]);
      }).pipe(Effect.provide(Layer.merge(sqlClientOverPglite(client), testRedis)), Effect.scoped);
    }),
);

it.effect(
  "deleting the account that owns a private Manager hands it to its next member, transcript and all",
  () =>
    Effect.gen(function* () {
      const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
        Effect.promise(() => opened.close()),
      );

      yield* Effect.gen(function* () {
        const db = yield* Database;
        const route = yield* openAuthRoute(client);
        const ada = yield* route.signUp("ada");
        const grace = yield* route.signUp("grace");
        const { shared } = yield* openWorkspaces(route, ada.id, grace.id);
        const manager = yield* openPrivateManager(ada.id, shared);
        yield* joinManager(manager.id, grace.id);

        const deleted = yield* route.post("delete-user", {}, ada.cookie);
        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK);

        const kept = yield* db
          .select({ agent: agentTable.userId, conversation: conversations.userId })
          .from(agentTable)
          .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
          .where(eq(agentTable.id, manager.id));

        assert.deepEqual(kept, [{ agent: grace.id, conversation: grace.id }]);
        const said = yield* queryManagerChat(yield* memberDb(grace.id), manager.id, { limit: 5 });
        assert.deepEqual(
          said.map(({ text }) => text),
          [
            "ada left, so grace now owns this Manager, and it runs on their subscriptions and API keys.",
          ],
        );
      }).pipe(Effect.provide(Layer.merge(sqlClientOverPglite(client), testRedis)), Effect.scoped);
    }),
);

it.effect(
  "deleting an account keeps the GitHub approval it asked for without naming it, in a workspace it has left too, and touches no one else's",
  () =>
    Effect.gen(function* () {
      const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
        Effect.promise(() => opened.close()),
      );

      yield* Effect.gen(function* () {
        const db = yield* Database;
        const route = yield* openAuthRoute(client);
        const ada = yield* route.signUp("ada");
        const grace = yield* route.signUp("grace");
        const { shared } = yield* openWorkspaces(route, ada.id, grace.id);
        const at = new Date("2026-12-31T12:00:00.000Z");

        const openOf = (slug: string) =>
          Effect.promise(() =>
            route.auth.api.createOrganization({ body: { name: slug, slug, userId: grace.id } }),
          );

        const left = yield* openOf("left");
        const theirs = yield* openOf("theirs");
        assert.ok(left && theirs);
        yield* Effect.promise(() =>
          route.auth.api.addMember({
            body: { userId: ada.id, organizationId: left.id, role: "admin" },
          }),
        );

        for (const id of [shared, left.id])
          assert.ok(yield* recordGitHubApprovalRequest(yield* memberDb(ada.id), id, at));

        assert.ok(yield* recordGitHubApprovalRequest(yield* memberDb(grace.id), theirs.id, at));
        yield* db
          .delete(member)
          .where(and(eq(member.organizationId, left.id), eq(member.userId, ada.id)));

        const deleted = yield* route.post("delete-user", {}, ada.cookie);
        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK);

        const kept = yield* db
          .select({ id: organizationTable.id, request: organizationTable.githubApprovalRequest })
          .from(organizationTable);

        const requestedAt = at.toISOString();

        assert.deepEqual(
          new Map(kept.map(({ id, request }) => [id, request])),
          new Map([
            [shared, { requestedByUserId: null, requestedAt }],
            [left.id, { requestedByUserId: null, requestedAt }],
            [theirs.id, { requestedByUserId: grace.id, requestedAt }],
          ]),
        );
      }).pipe(Effect.provide(Layer.merge(sqlClientOverPglite(client), testRedis)), Effect.scoped);
    }),
);

it.effect(
  "deleting an account leaves its agents, transcripts, and automations to the shared workspace without an owner, stopped and with their sandboxes released, and takes what was its alone",
  () =>
    Effect.gen(function* () {
      const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
        Effect.promise(() => opened.close()),
      );

      yield* Effect.gen(function* () {
        const db = yield* Database;
        const route = yield* openAuthRoute(client);
        const ada = yield* route.signUp("ada");
        const grace = yield* route.signUp("grace");
        const { shared } = yield* openWorkspaces(route, ada.id, grace.id);

        const conversationOf = (agentId: string) =>
          Effect.map(
            db
              .select({ id: agentTable.conversationId })
              .from(agentTable)
              .where(eq(agentTable.id, agentId)),
            ([row]) => {
              assert.ok(row);

              return row.id;
            },
          );

        const agentId = yield* openAgentOnOwnTask(ada.id, shared);
        const conversationId = yield* conversationOf(agentId);
        yield* openRunningTurn({ userId: ada.id, conversationId }, [{ member: ada.id }]);
        yield* db
          .update(conversations)
          .set({ runtimeSessionId: "session-of-ada" })
          .where(eq(conversations.id, conversationId));
        yield* db.insert(agentSessionSandboxTable).values({
          sessionId: "session-of-ada",
          agentId,
          provider: SANDBOX_PROVIDER.VERCEL,
          namespace: "",
          instanceId: "sandbox-of-ada",
          recordedAt: new Date("2099-01-01T00:00:00.000Z"),
        });

        const theirs = yield* openPrivateManager(grace.id, shared);
        const theirTask = yield* openPrivateTask(grace.id, shared, theirs.id, "Their work");
        const theirAgent = yield* openTaskAgent(grace.id, shared, theirTask.id);

        const chief = yield* openChiefOfStaff(ada.id, shared);
        const alone = yield* openPrivateManager(ada.id, shared);
        const secret = yield* openPrivateTask(ada.id, shared, alone.id, "Private work");
        const secretAgent = yield* openTaskAgent(ada.id, shared, secret.id);

        const marks = yield* taskMarks(grace.id, [secret.id, theirTask.id]);
        yield* marks.mark;

        const personal = [
          chief.conversationId,
          alone.conversationId,
          yield* conversationOf(secretAgent),
        ];

        yield* stampPresence(ada.id);
        yield* stampPresence(grace.id);
        const adaDb = yield* memberDb(ada.id);
        const graceDb = yield* memberDb(grace.id);
        yield* holdPush(adaDb, { agentId, turnId: "turn-of-ada" });
        yield* holdPush(graceDb, { agentId: theirAgent, turnId: "turn-of-grace" });

        for (const { id } of [ada, grace])
          yield* keepMacAppIcon(id, "com.apple.Safari", {
            standing: MAC_APP_ICON_STANDING.DRAWN,
            iconPng: "iVBORw0KGgo=",
          });

        const phones = yield* Effect.forEach([ada.id, grace.id], (userId) =>
          Effect.gen(function* () {
            const member = yield* memberDb(userId);
            const phone = { token: `phone-of-${userId}`, environment: PUSH_ENVIRONMENT.SANDBOX };
            yield* registerPushDevice(member, { ...phone, bundleId: "dev.vespin.ios" });
            yield* registerLiveActivityToken(member, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, "live");
            const [standing] = yield* listLiveActivityPhones(userId);
            assert.ok(standing);

            return { userId, pushDeviceId: standing.pushDeviceId };
          }),
        );

        const deleted = yield* route.post("delete-user", {}, ada.cookie);
        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK);

        const dueAfter = yield* listDuePhones(new Date(8.64e15), 10);
        assert.deepEqual(
          dueAfter.map(({ userId }) => userId),
          [grace.id],
        );
        assert.deepEqual(
          (yield* Effect.forEach(phones, readLiveActivityState)).map((state) => state !== null),
          [false, true],
        );

        assert.deepEqual(
          yield* db
            .select({ agent: agentTable.userId, conversation: conversations.userId })
            .from(agentTable)
            .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
            .where(eq(agentTable.id, agentId)),
          [{ agent: null, conversation: null }],
        );
        assert.deepEqual(
          yield* db
            .select({ owner: messages.userId, sender: messages.senderUserId })
            .from(messages)
            .where(eq(messages.conversationId, conversationId)),
          [{ owner: null, sender: null }],
        );
        assert.deepEqual(
          yield* db
            .select({ owner: turns.userId, status: turns.status })
            .from(turns)
            .where(eq(turns.conversationId, conversationId)),
          [{ owner: null, status: TURN_STATUS.FAILED }],
        );
        assert.deepEqual(
          yield* db
            .select({ owner: automation.userId, enabled: automation.enabled })
            .from(automation)
            .where(eq(automation.organizationId, shared)),
          [{ owner: null, enabled: false }],
        );
        assert.deepEqual(
          (yield* dueSandboxReleaseTombstones(
            { namespace: "", providers: [SANDBOX_PROVIDER.VERCEL] },
            new Date(),
            10,
          )).map(({ instanceId }) => instanceId),
          ["sandbox-of-ada"],
        );

        assert.deepEqual(
          yield* db
            .select({ id: conversations.id })
            .from(conversations)
            .where(inArray(conversations.id, personal)),
          [],
        );
        assert.deepEqual(
          yield* db.select({ id: task.id }).from(task).where(eq(task.id, secret.id)),
          [],
        );
        assert.deepEqual(yield* marks.read, [false, true]);
        assert.deepEqual(
          yield* db
            .select({ owner: agentTable.userId, task: agentTable.taskId })
            .from(agentTable)
            .where(eq(agentTable.id, theirAgent)),
          [{ owner: grace.id, task: theirTask.id }],
        );
        assert.deepEqual(
          yield* db
            .select({ owner: agentTable.userId })
            .from(agentTable)
            .where(eq(agentTable.id, theirs.id)),
          [{ owner: grace.id }],
        );
        assert.ok(Option.isNone(yield* readLastActive(ada.id)));
        assert.ok(Option.isSome(yield* readLastActive(grace.id)));
        assert.ok(Option.isNone(yield* readMacAppIcon(ada.id, "com.apple.Safari")));
        assert.ok(Option.isSome(yield* readMacAppIcon(grace.id, "com.apple.Safari")));
        assert.deepEqual(yield* takeAbsentHoldsOf(adaDb, new Date()), []);
        assert.equal((yield* takeAbsentHoldsOf(graceDb, new Date())).length, 1);
      }).pipe(Effect.provide(Layer.merge(sqlClientOverPglite(client), testRedis)), Effect.scoped);
    }),
);

it.effect(
  "deleting an account drops every reader's marks on the comment threads its Inbox and its own workspace took, and no other thread's",
  () =>
    Effect.gen(function* () {
      const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
        Effect.promise(() => opened.close()),
      );

      yield* Effect.gen(function* () {
        const db = yield* Database;
        const route = yield* openAuthRoute(client);
        const ada = yield* route.signUp("ada");
        const grace = yield* route.signUp("grace");
        const { solo, shared } = yield* openWorkspaces(route, ada.id, grace.id);
        const manager = yield* openManagerAgent(grace.id, shared);
        const reader = yield* memberDb(grace.id);

        const markedOn = (columns: {
          readonly workspaceId: string;
          readonly attachmentId?: string;
        }) =>
          Effect.gen(function* () {
            const id = randomUUID();
            const now = new Date();
            yield* db.insert(descriptionCommentThread).values({
              id,
              pageId: randomUUID(),
              pageVersion: 1,
              scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
              quote: "",
              section: "",
              status: DESCRIPTION_COMMENT_STATUS.OPEN,
              revision: 1,
              createdAt: now,
              updatedAt: now,
              ...columns,
            });
            const on = { kind: READ_STATE_TARGET.COMMENT_THREAD, id } as const;
            yield* markTargetUnread(reader, on);

            return on;
          });

        const attachmentId = randomUUID();
        yield* db.insert(attachment).values({
          id: attachmentId,
          organizationId: shared,
          inboxItemId: yield* openInboxItem(ada.id, shared, null, manager.id, false),
          kind: INBOX_ATTACHMENT_KIND.IMAGE,
          contentType: "image/png",
          byteCount: 1,
          blobKey: `attachments/${attachmentId}`,
          createdAt: new Date(),
        });

        const marked = [
          yield* markedOn({ workspaceId: solo }),
          yield* markedOn({ workspaceId: shared, attachmentId }),
          yield* markedOn({ workspaceId: shared }),
        ];

        const deleted = yield* route.post("delete-user", {}, ada.cookie);
        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK);

        assert.deepEqual(
          (yield* readReadStates(reader, marked)).map(({ markedUnread }) => markedUnread),
          [false, false, true],
        );
      }).pipe(Effect.provide(Layer.merge(sqlClientOverPglite(client), testRedis)), Effect.scoped);
    }),
);

it.effect("a deleted account's cleanup finishes though Redis cannot forget its held pushes", () =>
  Effect.gen(function* () {
    const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
      Effect.promise(() => opened.close()),
    );

    const forgotten: string[] = [];

    yield* Effect.gen(function* () {
      const { use } = yield* Redis;
      yield* use((redis) => redis.set("held-push-holders", "not a sorted set"));
      const db = yield* memberDb("deleted-account");
      assert.equal((yield* Effect.flip(forgetHeldPushes(db)))._tag, "RedisFailure");

      yield* afterAccountDeletion("deleted-account", {
        grants: [],
        signIns: [],
        schedules: [{ id: "schedule-of-ada", organizationId: "workspace-of-ada" }],
        inboxItemIds: [],
        email: undefined,
        commentThreadIds: [],
        phones: [],
      });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          sqlClientOverPglite(client),
          testRedis,
          accountDeletionTestServices,
          Layer.succeed(AutomationCadence, {
            keep: () => Effect.void,
            forget: ({ id }) => Effect.sync(() => forgotten.push(id)),
            publish: () => Effect.void,
            fireDue: Effect.succeed(0),
          }),
        ),
      ),
    );

    assert.deepEqual(forgotten, ["schedule-of-ada"]);
  }),
);
