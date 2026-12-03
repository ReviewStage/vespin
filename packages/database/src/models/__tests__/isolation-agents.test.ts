/**
 * isolation-agents.test.ts -- an agent and its conversation, which no account outside its reach reads or writes.
 *
 * Over a real dialect, a workspace's agents, their tabs, followers, pull requests, sandboxes, and calls reach
 * none but the account, member, or workspace they belong to: each case
 * writes as one synthetic account and reads, changes, or deletes as
 * another, a teammate, or an outsider. The cases share one PGlite, so each
 * opens its own accounts and workspaces and never reads a table whole.
 */

import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { describe, it } from "@effect/vitest";
import { APPROVAL_STATUS } from "@repo/features/agent-approval-wire";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
  type PullRequestState,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { REPLY_BUTTON_ACTION } from "@repo/features/reply-button-wire";
import { RUN_EVENT, RUN_TURN_ORIGIN, TURN_TRIGGER } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { asc, eq } from "drizzle-orm";
import { Clock, DateTime, Effect, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { agentApproval } from "../../schemas/agent-approval.js";
import { agentPin } from "../../schemas/agent-pin.js";
import { member, organization, user } from "../../schemas/auth.js";
import { conversations, turns } from "../../schemas/storage.js";
import { task } from "../../schemas/task.js";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  MESSAGE_SENDER,
} from "../../storage-vocabulary.js";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openTaskAgent,
  openWorkspace,
  startTask,
} from "../../testing/index.js";
import {
  answerApproval,
  listPendingApprovals,
  readApproval,
  recordApprovalAsked,
} from "../agent-approvals.js";
import {
  type BrowserTabAction,
  listBrowserTabs,
  readBrowserTab,
  upsertBrowserTab,
} from "../agent-browser-tabs.js";
import {
  followAgent,
  listAgentFollowers,
  setAgentFollowerMachines,
  unfollowAgent,
} from "../agent-follower-store.js";
import { readAgentPullRequests, recordAgentPullRequests } from "../agent-pull-requests.js";
import { readAgentRepositories } from "../agent-repositories.js";
import {
  type AgentRunnerRecord,
  readAgentRunnerRecord,
  writeAgentRunnerRecord,
} from "../agent-runner-record.js";
import { recordAgentSandboxOpen, runningAgentSandboxesOf } from "../agent-sandboxes.js";
import {
  type Agent,
  archiveAgent,
  createAgent,
  deleteAgent,
  listPublishedAgentsById,
  listVisibleAgentsByIdPrefix,
  listWorkspaceAgents,
  type NewAgent,
  type NewAgentRepository,
  pinAgent,
  readAgent,
  readAgentHeaderOfConversation,
  readAgentOfConversation,
  readAgentRouting,
  readMessageableAgent,
  readNativeHanded,
  readRunnerTokenConversation,
  readVisibleAgent,
  readVisibleAgentWorkspace,
  recordAgentNativeSession,
  recordAgentRunnerToken,
  recordNativeHanded,
  taskNamesOf,
  updateAgentTargetDevice,
} from "../agent-store.js";
import { createAutomation, recordAutomationRun } from "../automation-store.js";
import { registerDevice } from "../device-store.js";
import { claimReplyButtonPress, makeReplyButton, readReplyButton } from "../reply-buttons.js";
import { readRunAgents } from "../run-agents.js";
import { createTask } from "../task-store.js";
import {
  deleteVoiceCall,
  insertVoiceCall,
  listStandingVoiceCalls,
  readVoiceCall,
} from "../voice-calls.js";
import { type ConversationTarget, storeWriter } from "../writer.js";

it.layer(getTestDB())(
  "an agent and its conversation, which no account outside its reach reads or writes",
  (it) => {
    describe("the coding-agent store", () => {
      const openConversation = (
        userId: string,
        kind: (typeof CONVERSATION_KIND)[keyof typeof CONVERSATION_KIND],
        parentConversationId?: string,
        createdAt?: Date,
      ) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = randomUUID();
          yield* db.insert(conversations).values({
            id,
            userId,
            kind,
            ...(parentConversationId === undefined ? undefined : { parentConversationId }),
            ...(createdAt === undefined ? undefined : { createdAt }),
          });

          return id;
        });

      /** A workspace the account is a member of, as the organization plugin would leave the rows. */
      const openWorkspace = (userId: string) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = randomUUID();
          const now = yield* DateTime.nowAsDate;
          yield* db
            .insert(organization)
            .values({ id, name: "Test Workspace", slug: `workspace-${id}`, createdAt: now });
          yield* db.insert(member).values({
            id: randomUUID(),
            organizationId: id,
            userId,
            role: "owner",
            createdAt: now,
          });

          return id;
        });

      /** An agent of the workspace, on a task of its own unless a task is given, on the repository and at the instant given where they are. */
      const workspaceAgent = (
        userId: string,
        organizationId: string,
        patch: {
          readonly repository?: string;
          readonly createdAt?: Date;
          readonly taskId?: string;
          readonly title?: string;
          readonly automationName?: string;
          readonly model?: string;
        } = {},
      ) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = randomUUID();
          const conversationId = yield* openConversation(userId, CONVERSATION_KIND.AGENT);

          const taskId =
            patch.taskId ?? (yield* createTask(userId, { organizationId, name: "Flaky tests" })).id;

          yield* db.insert(agentTable).values({
            id,
            organizationId,
            userId,
            conversationId,
            taskId,
            ...(patch.title === undefined ? undefined : { title: patch.title }),
            ...(patch.automationName === undefined
              ? undefined
              : {
                  automationOrigin: {
                    name: patch.automationName,
                    firing: { kind: "webhook", bytes: 0 },
                    prompt: "Triage the night's issues.",
                  },
                }),
            model: patch.model ?? "anthropic/claude-opus-5.5",
            effort: "high",
            prompt: "Sweep the flaky tests.",
            repository: patch.repository ?? "acme/api",
            idempotencyKey: randomUUID(),
            ...(patch.createdAt === undefined ? undefined : { createdAt: patch.createdAt }),
          });

          return { agentId: id, conversationId, taskId };
        });

      describe("the coding-agent store's agents read by id", () => {
        it.effect(
          "agents named by id are read for any member of their workspace, an archived one among them, and as none for an account outside it",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              yield* openWorkspace(outsider);
              const first = yield* workspaceAgent(starter, workspace);
              const second = yield* workspaceAgent(starter, workspace);
              yield* archiveAgent(starter, second.agentId, true);

              const read = yield* listPublishedAgentsById(teammate, [
                first.agentId,
                second.agentId,
                randomUUID(),
              ]);

              assert.deepEqual(
                read.map(({ agent, published }) => [
                  agent.id,
                  agent.archivedAt !== null,
                  published,
                ]),
                [
                  [first.agentId, false, null],
                  [second.agentId, true, null],
                ],
              );
              assert.deepEqual(
                yield* listPublishedAgentsById(outsider, [first.agentId, second.agentId]),
                [],
                "another workspace's agents are none of an outsider's",
              );
              assert.deepEqual(
                [
                  yield* readVisibleAgentWorkspace(teammate, first.agentId),
                  yield* readVisibleAgent(outsider, first.agentId),
                  yield* readVisibleAgentWorkspace(outsider, first.agentId),
                ],
                [Option.some(workspace), Option.none(), Option.none()],
              );
            }),
        );

        it.effect(
          "an agent on no task is read by id by a member of its workspace, and as none for an account outside it",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              yield* openWorkspace(outsider);
              const { agentId } = yield* workspaceAgent(starter, workspace);
              yield* Effect.flatMap(Database, (db) =>
                db.update(agentTable).set({ taskId: null }).where(eq(agentTable.id, agentId)),
              );

              assert.deepEqual(
                [
                  Option.map(yield* readVisibleAgent(teammate, agentId), (agent) => agent.id),
                  yield* readVisibleAgent(outsider, agentId),
                ],
                [Option.some(agentId), Option.none()],
              );
            }),
        );

        it.effect(
          "an agent the App reaches, on a task on its starter's own token, is read by id by its starter and by no teammate who does not see the task, while the read an agent makes of itself keeps the agent's reach alone",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);

              const task = yield* createTask(starter, {
                organizationId: workspace,
                name: "Billing",
                repository: "acme/relay",
                githubAccess: GITHUB_ACCESS.TOKEN,
              });

              const started = yield* createAgent(starter, {
                taskId: task.id,
                descriptionSnapshot: "# Billing",
                prompt: null,
                idempotencyKey: randomUUID(),
                model: "anthropic/claude-opus-5.5",
                effort: "high",
                repository: "acme/relay",
                githubAccess: GITHUB_ACCESS.APP,
                runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              });

              const agentId = Option.getOrThrow(started).agent.id;

              assert.deepEqual(
                [
                  Option.isSome(yield* readVisibleAgent(starter, agentId)),
                  Option.isNone(yield* readVisibleAgent(teammate, agentId)),
                  yield* listPublishedAgentsById(teammate, [agentId]),
                  Option.isSome(yield* readAgent(teammate, agentId)),
                ],
                [true, true, [], true],
              );
            }),
        );

        it.effect(
          "a member's Chief of Staff is read, listed, and found by its id's start by that member alone, while a teammate may still hand it a message by its id",
          () =>
            Effect.gen(function* () {
              const ada = yield* openAccount;
              const dean = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(ada);
              yield* joinWorkspace(workspace, dean);
              yield* openWorkspace(outsider);
              const chief = yield* openChiefOfStaff(ada, workspace);

              const listedBy = (userId: string) =>
                Effect.map(listWorkspaceAgents(userId, workspace, { limit: 10 }), (agents) =>
                  agents.map((agent) => agent.id),
                );

              const prefix = chief.id.slice(0, 8);
              const found = (read: Option.Option<Agent>) => Option.map(read, (agent) => agent.id);

              assert.deepEqual(
                {
                  read: [
                    found(yield* readVisibleAgent(ada, chief.id)),
                    found(yield* readVisibleAgent(dean, chief.id)),
                    found(yield* readAgent(dean, chief.id)),
                  ],
                  listed: [yield* listedBy(ada), yield* listedBy(dean)],
                  byPrefix: [
                    (yield* listVisibleAgentsByIdPrefix(ada, workspace, prefix, 5)).length,
                    (yield* listVisibleAgentsByIdPrefix(dean, workspace, prefix, 5)).length,
                  ],
                  messageable: [
                    found(yield* readMessageableAgent(dean, chief.id)),
                    found(yield* readMessageableAgent(outsider, chief.id)),
                  ],
                },
                {
                  read: [Option.some(chief.id), Option.none(), Option.none()],
                  listed: [[chief.id], []],
                  byPrefix: [1, 0],
                  messageable: [Option.some(chief.id), Option.none()],
                },
              );
            }),
        );

        it.effect(
          "an agent started on no task stands in the workspace for its member, and an account outside the workspace starts none there",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              const outsider = yield* openAccount;
              yield* openWorkspace(outsider);

              const start = (userId: string) =>
                createAgent(userId, {
                  taskId: null,
                  workspaceId: workspace,
                  descriptionSnapshot: null,
                  prompt: "Watch the billing queue.",
                  idempotencyKey: randomUUID(),
                  model: "anthropic/claude-opus-5.5",
                  effort: "high",
                  repository: null,
                  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
                }).pipe(Effect.map(Option.map((started) => started.agent)));

              const made = Option.getOrThrow(yield* start(starter));

              assert.deepEqual([made.taskId, made.organizationId], [null, workspace]);
              assert.ok(Option.isNone(yield* start(outsider)));
            }),
        );
      });
      describe("the coding-agent store's agents of a workspace", () => {
        it.effect(
          "a workspace's agents are listed newest first for any member, an archived one left out unless asked for, narrowed to a repository whatever its case or to the account's own, held to the limit, and none for an account outside it",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              const elsewhere = yield* openWorkspace(outsider);
              yield* Effect.flatMap(Database, (db) =>
                db.insert(member).values({
                  id: randomUUID(),
                  organizationId: workspace,
                  userId: teammate,
                  role: "member",
                  createdAt: new Date("2026-10-14T12:00:00Z"),
                }),
              );

              const at = (hour: number) =>
                new Date(`2026-10-14T${String(hour).padStart(2, "0")}:00:00Z`);

              const oldest = yield* workspaceAgent(starter, workspace, { createdAt: at(8) });

              const web = yield* workspaceAgent(teammate, workspace, {
                repository: "Acme/Web",
                createdAt: at(9),
              });

              const archived = yield* workspaceAgent(starter, workspace, { createdAt: at(10) });
              const newest = yield* workspaceAgent(starter, workspace, { createdAt: at(11) });
              yield* workspaceAgent(outsider, elsewhere, { createdAt: at(12) });
              yield* Effect.flatMap(Database, (db) =>
                db
                  .update(agentTable)
                  .set({ archivedAt: at(13) })
                  .where(eq(agentTable.id, archived.agentId)),
              );

              const ids = (agents: readonly { readonly id: string }[]) =>
                agents.map((agent) => agent.id);

              assert.deepEqual(
                ids(yield* listWorkspaceAgents(teammate, workspace, { limit: 10 })),
                [newest.agentId, web.agentId, oldest.agentId],
              );
              assert.deepEqual(
                ids(
                  yield* listWorkspaceAgents(starter, workspace, {
                    repository: "acme/web",
                    limit: 10,
                  }),
                ),
                [web.agentId],
              );
              assert.deepEqual(
                ids(
                  yield* listWorkspaceAgents(teammate, workspace, {
                    includeArchived: true,
                    limit: 10,
                  }),
                ),
                [newest.agentId, archived.agentId, web.agentId, oldest.agentId],
              );
              assert.deepEqual(ids(yield* listWorkspaceAgents(starter, workspace, { limit: 2 })), [
                newest.agentId,
                web.agentId,
              ]);
              assert.deepEqual(yield* listWorkspaceAgents(outsider, workspace, { limit: 10 }), []);

              // An agent on a plan is listed with the rest, and alone where its plan is named.
              const invitations = yield* createTask(teammate, {
                organizationId: workspace,
                name: "Teammate invitations",
              });

              const oldTask = yield* createTask(starter, {
                organizationId: workspace,
                name: "Old",
              });

              const onTask = yield* workspaceAgent(teammate, workspace, {
                taskId: invitations.id,
                createdAt: at(15),
              });

              assert.deepEqual(
                ids(
                  yield* listWorkspaceAgents(starter, workspace, {
                    taskId: invitations.id,
                    includeArchived: true,
                    limit: 10,
                  }),
                ),
                [onTask.agentId],
              );
              assert.equal(
                ids(yield* listWorkspaceAgents(starter, workspace, { limit: 10 }))[0],
                onTask.agentId,
              );

              const elsewhereTask = yield* createTask(outsider, {
                organizationId: elsewhere,
                name: "Elsewhere",
              });

              const names = yield* taskNamesOf(starter, [
                invitations.id,
                oldTask.id,
                elsewhereTask.id,
                invitations.id,
              ]);

              assert.equal(
                names.size,
                2,
                "a plan of a workspace the account is not in names nothing",
              );
              assert.deepEqual(names.get(invitations.id), { name: "Teammate invitations" });
              assert.deepEqual(names.get(oldTask.id), { name: "Old" });
              assert.equal((yield* taskNamesOf(outsider, [invitations.id])).size, 0);
              assert.deepEqual(
                yield* listWorkspaceAgents(outsider, workspace, {
                  includeArchived: true,
                  limit: 10,
                }),
                [],
              );
            }),
        );
      });
      describe("the coding-agent store's kept pull request", () => {
        it.effect(
          "an agent's default machine is set by a member of its workspace, and an outsider's write sets nothing",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              yield* openWorkspace(outsider);
              const { agentId } = yield* workspaceAgent(starter, workspace);
              const [studio, outsiders] = [randomUUID(), randomUUID()];
              yield* registerDevice(starter, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
              yield* registerDevice(outsider, { id: outsiders, name: "Laptop", ...DEVICE_LAYOUT });

              const targetOf = Effect.map(
                Database.use((db) =>
                  db
                    .select({ target: agentTable.targetDeviceId })
                    .from(agentTable)
                    .where(eq(agentTable.id, agentId)),
                ),
                ([row]) => row?.target,
              );

              yield* updateAgentTargetDevice(teammate, agentId, studio);
              const set = yield* targetOf;
              yield* updateAgentTargetDevice(outsider, agentId, outsiders);

              assert.equal(set, studio);
              assert.equal(yield* targetOf, studio);
            }),
        );
      });
      describe("the coding-agent store's routing of an agent", () => {
        const startIn = (
          starter: string,
          organizationId: string,
          routing: Pick<NewAgent, "runtime" | "payer"> = { runtime: CONVERSATION_RUNTIME.RETIRED },
        ) =>
          Effect.gen(function* () {
            const { id: taskId } = yield* createTask(starter, {
              organizationId,
              name: "Flaky tests",
            });

            const started = yield* createAgent(starter, {
              taskId,
              descriptionSnapshot: null,
              prompt: "Sweep the flaky tests.",
              idempotencyKey: randomUUID(),
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              repository: "acme/api",
              ...routing,
            });

            return Option.getOrThrow(started).agent;
          });

        it.effect(
          "a runner's bearer digest finds nothing once its starter left the agent's workspace",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const workspace = yield* openWorkspace(starter);

              const agent = yield* startIn(starter, workspace, {
                runtime: CONVERSATION_RUNTIME.CODEX,
                payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
              });

              yield* recordAgentRunnerToken(starter, agent.id, "digest-departed");

              yield* leaveWorkspace(workspace, starter);

              assert.ok(Option.isNone(yield* readRunnerTokenConversation("digest-departed")));
            }),
        );

        it.effect(
          "an account outside the agent's workspace reads none of its routing and writes neither its session nor its bearer",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* openWorkspace(outsider);

              const agent = yield* startIn(starter, workspace, {
                runtime: CONVERSATION_RUNTIME.CODEX,
                payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
              });

              yield* recordAgentNativeSession(starter, agent.id, "thread-1");
              yield* recordAgentRunnerToken(starter, agent.id, "digest-1");
              const own = { userId: starter, conversationId: agent.conversationId };
              yield* recordNativeHanded(own, { spoken: true });

              const read = yield* readAgentRouting(outsider, agent.id);
              const wroteSession = yield* recordAgentNativeSession(outsider, agent.id, "thread-2");
              const wroteToken = yield* recordAgentRunnerToken(outsider, agent.id, "digest-2");
              const theirs = { userId: outsider, conversationId: agent.conversationId };
              yield* recordNativeHanded(theirs, { task: "task-key" });

              assert.ok(Option.isNone(read));
              assert.deepEqual([wroteSession, wroteToken], [false, false]);
              assert.equal(yield* readNativeHanded(theirs), null);
              assert.deepEqual(yield* readNativeHanded(own), { spoken: true });
              assert.deepEqual(Option.getOrThrow(yield* readAgentRouting(starter, agent.id)), {
                runtime: CONVERSATION_RUNTIME.CODEX,
                nativeSession: "thread-1",
                runnerTokenHash: "digest-1",
                payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
                subscriptionId: null,
                pendingSwitch: null,
              });
            }),
        );
      });
      describe("the coding-agent store's agent of a conversation", () => {
        const startIn = (starter: string, organizationId: string) =>
          Effect.gen(function* () {
            const { id: taskId } = yield* createTask(starter, {
              organizationId,
              name: "Flaky tests",
            });

            const started = yield* createAgent(starter, {
              taskId,
              descriptionSnapshot: null,
              prompt: "Sweep the flaky tests.",
              idempotencyKey: randomUUID(),
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              repository: "acme/api",
              title: "Flaky tests",
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            });

            return Option.getOrThrow(started).agent;
          });

        it.effect(
          "a conversation's agent header reads its agent for the workspace's members alone, and none once the reader left",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const stranger = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              const agent = yield* startIn(starter, workspace);

              const header = {
                id: agent.id,
                userId: starter,
                organizationId: workspace,
                taskId: agent.taskId,
                repository: "acme/api",
                title: "Flaky tests",
                archivedAt: null,
                machine: AGENT_MACHINE.VERCEL,
              };

              assert.deepEqual(
                yield* readAgentHeaderOfConversation(starter, agent.conversationId),
                Option.some(header),
              );
              assert.deepEqual(
                yield* readAgentHeaderOfConversation(teammate, agent.conversationId),
                Option.some(header),
              );
              assert.deepEqual(
                yield* readAgentHeaderOfConversation(stranger, agent.conversationId),
                Option.none(),
              );
              assert.deepEqual(
                yield* readAgentOfConversation(stranger, agent.conversationId),
                Option.none(),
              );

              yield* leaveWorkspace(workspace, teammate);
              assert.deepEqual(
                yield* readAgentHeaderOfConversation(teammate, agent.conversationId),
                Option.none(),
              );
            }),
        );
      });
      describe("the coding-agent store's delete of an agent", () => {
        it.effect(
          "a teammate's delete takes the agent and its pins, and stamps its conversation deleted; one that no longer stands stopped refuses with nothing written, and an outsider reaches nothing",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              yield* openWorkspace(outsider);
              const { agentId, conversationId } = yield* workspaceAgent(starter, workspace);
              yield* pinAgent(starter, agentId, true);
              const retired: string[][] = [];

              const guard = (stopped: boolean) => ({
                standsStopped: () => Effect.succeed(stopped),
                beforeDelete: (ids: readonly string[]) =>
                  Effect.sync(() => void retired.push([...ids])),
              });

              assert.ok(Option.isNone(yield* deleteAgent(outsider, agentId, guard(true))));
              const refused = yield* Effect.result(deleteAgent(teammate, agentId, guard(false)));
              assert.equal(Result.isFailure(refused) && refused.failure._tag, "TaskAgentUnstopped");
              assert.ok(Option.isSome(yield* readAgent(starter, agentId)));
              assert.deepEqual(retired, [], "a refused delete retires nothing");

              const deleted = yield* deleteAgent(teammate, agentId, guard(true));
              assert.match(Option.getOrThrow(deleted).txid, /^\d+$/u);
              assert.deepEqual(retired, [[conversationId]]);
              assert.ok(Option.isNone(yield* readAgent(starter, agentId)));
              const db = yield* Database;

              const pins = yield* db
                .select({ userId: agentPin.userId })
                .from(agentPin)
                .where(eq(agentPin.agentId, agentId));

              const left = yield* db
                .select({ id: conversations.id })
                .from(conversations)
                .where(eq(conversations.id, conversationId));

              assert.deepEqual([pins, left], [[], []]);
              assert.ok(Option.isNone(yield* deleteAgent(starter, agentId, guard(true))));
            }),
        );
      });
      describe("the coding-agent store's search of a workspace's agents", () => {
        it.effect(
          "the words find an agent by the name it is shown by, its title, else its automation's name, else its model, or by its task's name, and never another workspace's agent",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(owner);
              const elsewhere = yield* openWorkspace(outsider);
              yield* joinWorkspace(workspace, teammate);

              const titled = yield* workspaceAgent(teammate, workspace, {
                title: "Fix the invite flow",
                automationName: "Weekly digest",
              });

              const automated = yield* workspaceAgent(owner, workspace, {
                automationName: "Nightly triage",
              });

              const untitled = yield* workspaceAgent(owner, workspace, {
                model: "openai/gpt-5.1-codex",
              });

              const invitations = yield* createTask(owner, {
                organizationId: workspace,
                name: "Teammate invitations",
              });

              const onTask = yield* workspaceAgent(owner, workspace, {
                taskId: invitations.id,
                title: "Send the reminder",
              });

              yield* workspaceAgent(outsider, elsewhere, {
                title: "Fix the invite flow",
                automationName: "Nightly triage",
              });

              const found = (userId: string, words: string) =>
                Effect.map(listWorkspaceAgents(userId, workspace, { words, limit: 10 }), (agents) =>
                  agents.map((agent) => agent.id).toSorted(),
                );

              assert.deepEqual(yield* found(owner, "night"), [automated.agentId]);
              // A title names the agent in its automation's place.
              assert.deepEqual(yield* found(owner, "weekly"), []);
              assert.deepEqual(yield* found(owner, "invite"), [titled.agentId]);
              assert.deepEqual(yield* found(owner, "GPT 5.1 Codex"), [untitled.agentId]);
              assert.deepEqual(yield* found(owner, "invitations"), [onTask.agentId]);
              // Each word is found in the name or in the task's name, whichever holds it.
              assert.deepEqual(yield* found(owner, "send  INVITATIONS"), [onTask.agentId]);
              assert.deepEqual(yield* found(owner, "invitations send"), [onTask.agentId]);
              assert.deepEqual(yield* found(owner, "reminder nothing"), []);
              assert.deepEqual(yield* found(owner, "send 100%"), []);
              // A query of only whitespace narrows nothing.
              assert.equal((yield* found(owner, "  \t ")).length, 4);
              assert.deepEqual(yield* found(outsider, "invite"), []);
            }),
        );
      });
    });

    describe("a coding agent's asks", () => {
      /**
       * A starter's coding agent on a task of a workspace a teammate shares, with
       * a turn running, and an outsider in a workspace of their own.
       */
      const openRunningAgent = Effect.gen(function* () {
        const [starter, teammate, outsider] = [
          yield* openAccount,
          yield* openAccount,
          yield* openAccount,
        ];

        const workspace = yield* openWorkspace(starter);
        yield* joinWorkspace(workspace, teammate);
        yield* openWorkspace(outsider);
        const task = yield* createTask(starter, { organizationId: workspace, name: "Checkout" });

        const started = yield* createAgent(starter, {
          taskId: task.id,
          descriptionSnapshot: "# Checkout",
          prompt: null,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/shop",
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const { agent } = Option.getOrThrow(started);

        const target: ConversationTarget = {
          userId: starter,
          conversationId: agent.conversationId,
        };

        const writer = yield* storeWriter({ tools: {} });
        yield* writer.writeAwaitingLine(
          target,
          { text: "Fix the checkout.", clientKey: "first", sender: { kind: MESSAGE_SENDER.APP } },
          Effect.succeed(true),
        );

        const [turn] = yield* Database.use((db) =>
          db
            .select({ id: turns.id })
            .from(turns)
            .where(eq(turns.conversationId, agent.conversationId)),
        );

        assert.ok(turn !== undefined);
        yield* writer.consume(target, {
          kind: RUN_EVENT.TURN_STARTED,
          conversationId: sessionKey(agent.conversationId),
          turnId: turn.id,
          sequence: 1,
          origin: RUN_TURN_ORIGIN.TYPED,
          trigger: TURN_TRIGGER.ASK,
          at: yield* Clock.currentTimeMillis,
          attempt: 0,
        });

        return { starter, teammate, outsider, agent, target, turnId: turn.id };
      });

      /** A call of the agent's held for a member's answer, under the turn named, by the CLI's id given. */
      const asked = (conversationId: string, turnId: string, requestId: string) =>
        Effect.gen(function* () {
          return yield* recordApprovalAsked({
            conversationId,
            turnId,
            requestId,
            toolUseId: `toolu_${requestId}`,
            subagentId: null,
            toolName: "Bash",
            title: "Run pnpm test?",
            description: null,
            input: { command: "pnpm test" },
            commandPrefix: null,
            at: new Date(yield* Clock.currentTimeMillis),
          });
        });

      /** How each of the conversation's asks stands, by the CLI's id, and what settled it. */
      const standingOf = (conversationId: string) =>
        Effect.map(
          Database.use((db) =>
            db
              .select({
                requestId: agentApproval.requestId,
                status: agentApproval.status,
                settledBy: agentApproval.settledBy,
              })
              .from(agentApproval)
              .where(eq(agentApproval.conversationId, conversationId))
              .orderBy(asc(agentApproval.requestId)),
          ),
          (rows) => rows.map((row) => [row.requestId, row.status, row.settledBy] as const),
        );

      it.effect("a member of another workspace neither reads nor answers an agent's ask", () =>
        Effect.gen(function* () {
          const { agent, outsider, starter, turnId } = yield* openRunningAgent;
          yield* asked(agent.conversationId, turnId, "a");
          const [pending] = yield* listPendingApprovals(starter, agent.id);
          assert.ok(pending !== undefined);

          assert.deepEqual(yield* listPendingApprovals(outsider, agent.id), []);
          assert.ok(Option.isNone(yield* readApproval(outsider, agent.id, pending.id)));

          const answered = yield* answerApproval({
            userId: outsider,
            agentId: agent.id,
            approvalId: pending.id,
            status: APPROVAL_STATUS.ALLOWED,
            at: new Date(yield* Clock.currentTimeMillis),
          });

          assert.ok(Option.isNone(answered));
          assert.deepEqual(yield* standingOf(agent.conversationId), [
            ["a", APPROVAL_STATUS.PENDING, null],
          ]);
        }),
      );
    });

    describe("an agent's Browser tabs", () => {
      /** A starter's coding agent on the task named, its browser named by its own conversation. */
      const startAgent = (starter: string, taskId: string) =>
        Effect.map(
          createAgent(starter, {
            taskId,
            descriptionSnapshot: "# Checkout",
            prompt: null,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: "acme/shop",
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
          (started) => Option.getOrThrow(started).agent,
        );

      /** A starter's task in a workspace a teammate shares, and two coding agents on it. */
      const openTask = Effect.gen(function* () {
        const [starter, teammate, outsider] = [
          yield* openAccount,
          yield* openAccount,
          yield* openAccount,
        ];

        const workspace = yield* openWorkspace(starter);
        yield* joinWorkspace(workspace, teammate);
        yield* openWorkspace(outsider);
        const started = yield* createTask(starter, { organizationId: workspace, name: "Checkout" });
        const agent = yield* startAgent(starter, started.id);
        const other = yield* startAgent(starter, started.id);

        return { starter, teammate, outsider, taskId: started.id, agent, other };
      });

      /** An agent's report of a page in a tab its browser names. */
      const action = (
        conversationId: string,
        targetId: string,
        address: string,
      ): BrowserTabAction => ({
        conversationId,
        targetId,
        address,
        title: `Title of ${address}`,
        openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
      });

      it.effect(
        "a task's tabs are listed to the members who reach it, each with the agent whose browser holds it, and to no one else",
        () =>
          Effect.gen(function* () {
            const { starter, teammate, outsider, taskId, agent, other } = yield* openTask;

            const coders = yield* upsertBrowserTab(
              action(agent.conversationId, "target-1", "http://localhost:3000/"),
            );

            yield* TestClock.adjust("1 second");

            const others = yield* upsertBrowserTab(
              action(other.conversationId, "target-1", "https://docs.test/"),
            );

            for (const member of [starter, teammate]) {
              const listed = Option.getOrThrow(yield* listBrowserTabs(member, { taskId }));
              assert.deepEqual(
                listed.map(({ tab, agent: holder }) => [tab.id, holder.id]),
                [
                  [coders.id, agent.id],
                  [others.id, other.id],
                ],
              );
            }

            assert.ok(Option.isNone(yield* listBrowserTabs(outsider, { taskId })));
            assert.ok(Option.isNone(yield* readBrowserTab(outsider, { taskId }, coders.id)));
            assert.ok(Option.isNone(yield* listBrowserTabs(starter, { taskId: randomUUID() })));
            const read = Option.getOrThrow(yield* readBrowserTab(teammate, { taskId }, coders.id));
            assert.deepEqual(read.agent, {
              id: agent.id,
              userId: starter,
              githubAccess: GITHUB_ACCESS.APP,
            });
          }),
      );

      it.effect(
        "an agent's tabs are kept from a teammate who reaches the agent but not its task on its starter's own token",
        () =>
          Effect.gen(function* () {
            const { starter, teammate, taskId, agent } = yield* openTask;
            yield* Database.use((db) =>
              db.update(task).set({ githubAccess: GITHUB_ACCESS.TOKEN }).where(eq(task.id, taskId)),
            );

            const tab = yield* upsertBrowserTab(
              action(agent.conversationId, "target-1", "https://shop.test/"),
            );

            const place = { agentId: agent.id };

            assert.deepEqual(
              Option.getOrThrow(yield* listBrowserTabs(starter, place)).map(({ tab }) => tab.id),
              [tab.id],
            );
            assert.ok(Option.isNone(yield* listBrowserTabs(teammate, place)));
            assert.ok(Option.isNone(yield* readBrowserTab(teammate, place, tab.id)));
          }),
      );
    });

    describe("the members following a Manager", () => {
      /** Charles's workspace with Dean a member of it and a Manager Charles started there, and Mallory's workspace beside it. */
      const openWorkspaces = Effect.gen(function* () {
        const charles = yield* openAccount;
        const dean = yield* openAccount;
        const mallory = yield* openAccount;
        const workspace = yield* openWorkspace(charles);
        yield* openWorkspace(mallory);
        yield* joinWorkspace(workspace, dean);

        const started = yield* createAgent(charles, {
          taskId: null,
          workspaceId: workspace,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: null,
          descriptionSnapshot: null,
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          kind: AGENT_KIND.MANAGER,
        });

        const managerId = Option.getOrThrow(started).agent.id;

        return { charles, dean, mallory, workspace, managerId };
      });

      /**
       * Who follows the Manager, each by their id to whether they lend their
       * machines, as the account reads it, which the test expects it to reach.
       * Note that it is no list, because the test clock stands still, so every
       * follower follows at one instant and their order says nothing.
       */
      const followersOf = (userId: string, agentId: string) =>
        Effect.map(listAgentFollowers(userId, agentId), (read) =>
          Object.fromEntries(
            Option.getOrElse(read, () => assert.fail("the Manager was not reached")).map(
              (follower) => [follower.userId, follower.machines],
            ),
          ),
        );

      it.effect(
        "an account outside the Manager's workspace reads no followers and writes none, and no outsider follows",
        () =>
          Effect.gen(function* () {
            const { charles, dean, mallory, workspace, managerId } = yield* openWorkspaces;
            yield* followAgent(charles, { agentId: managerId, followerId: dean, machines: true });

            const outsiderAdds = yield* followAgent(mallory, {
              agentId: managerId,
              followerId: mallory,
              machines: true,
            });

            const outsiderAdded = yield* followAgent(charles, {
              agentId: managerId,
              followerId: mallory,
              machines: true,
            });

            assert.deepEqual(yield* listAgentFollowers(mallory, managerId), Option.none());
            assert.deepEqual([outsiderAdds, outsiderAdded], [Option.none(), Option.none()]);
            assert.deepEqual(yield* unfollowAgent(mallory, managerId, dean), Option.none());
            assert.deepEqual(
              yield* setAgentFollowerMachines(mallory, managerId, true),
              Option.none(),
            );

            yield* leaveWorkspace(workspace, dean);
            assert.deepEqual(yield* followersOf(charles, managerId), { [charles]: true });
          }),
      );
    });

    describe("the pull requests an agent opened", () => {
      /** An agent of the account's on a task of its workspace, in `acme/api`; its id. */
      const openAgent = (userId: string, organizationId: string) =>
        Effect.gen(function* () {
          const { id: taskId } = yield* createTask(userId, { organizationId, name: "Invitations" });

          const started = yield* createAgent(userId, {
            taskId,
            descriptionSnapshot: null,
            prompt: "Expire teammate invitations",
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: "acme/api",
            githubAccess: GITHUB_ACCESS.APP,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          });

          return Option.getOrThrow(started).agent.id;
        });

      /** A read of pull request `number` of `acme/api` from its own branch, in the state named. */
      const read = (number: number, state: PullRequestState) => ({
        repository: "acme/api",
        headBranch: `agent/${number}`,
        pullRequest: {
          number,
          title: "Expire teammate invitations",
          url: `https://github.com/acme/api/pull/${number}`,
          state,
          checks: CHECK_SUMMARY.PASSING,
          additions: 12,
          deletions: 3,
          changedFiles: 2,
        },
      });

      /** The agent's pull requests as the account reads them, by number and state, newest linked first. */
      const statesOf = (userId: string, agentId: string) =>
        Effect.map(readAgentPullRequests(userId, agentId), (rows) =>
          rows.map(({ pullRequest }) => [pullRequest.number, pullRequest.state]),
        );

      it.effect("are neither read nor written by an account outside the agent's workspace", () =>
        Effect.gen(function* () {
          const dean = yield* openAccount;
          const outsider = yield* openAccount;
          const agentId = yield* openAgent(dean, yield* openWorkspace(dean));
          yield* recordAgentPullRequests(dean, agentId, [read(41, PULL_REQUEST_STATE.OPEN)]);

          const written = yield* recordAgentPullRequests(outsider, agentId, [
            read(42, PULL_REQUEST_STATE.MERGED),
          ]);

          assert.equal(written, 0);
          assert.deepEqual(yield* readAgentPullRequests(outsider, agentId), []);
          assert.deepEqual(yield* statesOf(dean, agentId), [[41, PULL_REQUEST_STATE.OPEN]]);
        }),
      );
    });

    describe("the repositories an agent works in", () => {
      /** An agent of the account's on a task of its workspace, in the repository named and the extras beside it; its id. */
      const startedIn = (
        userId: string,
        organizationId: string,
        repository: string | null,
        extraRepositories?: readonly NewAgentRepository[],
      ) =>
        Effect.gen(function* () {
          const { id: taskId } = yield* createTask(userId, { organizationId, name: "Client bump" });

          const started = yield* createAgent(userId, {
            taskId,
            descriptionSnapshot: null,
            prompt: "Bump the client in both",
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository,
            startBranch: repository === null ? undefined : "release",
            githubAccess: GITHUB_ACCESS.APP,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            ...(extraRepositories === undefined ? undefined : { extraRepositories }),
          });

          return Option.getOrThrow(started).agent.id;
        });

      it.effect("are none to an account outside the agent's workspace", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const other = yield* openAccount;
          const workspace = yield* openWorkspace(owner);

          const agentId = yield* startedIn(owner, workspace, "acme/api", [
            { repository: "acme/web" },
          ]);

          assert.deepEqual(yield* readAgentRepositories(other, agentId), []);
        }),
      );
    });

    describe("a cloud agent's runner record", () => {
      const SESSION = "claude-code-0000019a5c3e-session";

      /** An account of its own with an agent of its own. */
      const openAgent = Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        const task = yield* startTask(userId, { name: "Invitations" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Invitations\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        return { userId, agentId: Option.getOrThrow(started).agent.id };
      });

      /** A runner running in the sandbox named, launched at event 7. */
      const runningIn = (agentId: string, sandboxName: string): AgentRunnerRecord => ({
        agentId,
        sandboxName,
        firstSequence: 7,
        fingerprint: "launch-digest",
        permissionMode: null,
        sandboxSessionId: `sbs_${sandboxName}`,
        commandId: "cmd_1",
      });

      it.effect("an account reads its own session's record, and never another account's", () =>
        Effect.gen(function* () {
          const owner = yield* openAgent;
          const other = yield* openAgent;
          const record = runningIn(owner.agentId, "agent-sandbox-one");
          yield* writeAgentRunnerRecord(owner.userId, SESSION, record);

          assert.deepEqual(
            yield* readAgentRunnerRecord(owner.userId, SESSION),
            Option.some(record),
          );
          assert.ok(Option.isNone(yield* readAgentRunnerRecord(other.userId, SESSION)));
        }),
      );
    });

    describe("when each cloud agent's sandbox was last used", () => {
      const OPENED = new Date("2026-11-10T12:00:00Z");
      const SECONDS_LATER = new Date("2026-11-10T12:00:30Z");
      const MINUTES_LATER = new Date("2026-11-10T12:02:00Z");

      /** A use at `at`, its cutoff a minute before it. */
      const useAt = (sandboxName: string, at: Date) => ({
        sandboxName,
        at,
        writtenBefore: new Date(at.getTime() - 60_000),
      });

      const openAgent = Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        const task = yield* startTask(userId, { name: "Invitations", repository: "acme/relay" });

        return yield* openTaskAgent(userId, task.workspaceId, task.id);
      });

      /**
       * The agent's conversation given a session, and its sandbox opened at `at`
       * under the name the service gives that session's sandbox: the prefix and
       * the first 32 hex digits of the session id's SHA-256; the session's id.
       */
      const sessionOpened = (agentId: string, at: Date) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const sessionId = `session-${randomUUID()}`;

          const [agent] = yield* db
            .select({ conversationId: agentTable.conversationId })
            .from(agentTable)
            .where(eq(agentTable.id, agentId));

          yield* db
            .update(conversations)
            .set({ runtimeSessionId: sessionId })
            .where(eq(conversations.id, agent?.conversationId ?? ""));
          const digest = createHash("sha256").update(sessionId).digest("hex").slice(0, 32);
          yield* recordAgentSandboxOpen(agentId, useAt(`agent-sandbox-${digest}`, at));

          return sessionId;
        });

      it.effect(
        "a workspace's running sandboxes are its agents' used since the cutoff, never another workspace's or one stopped since",
        () =>
          Effect.gen(function* () {
            const running = yield* openAgent;
            const stopped = yield* openAgent;
            const elsewhere = yield* openAgent;
            const db = yield* Database;

            const [workspace] = yield* db
              .select({ organizationId: agentTable.organizationId })
              .from(agentTable)
              .where(eq(agentTable.id, running));

            const organizationId = workspace?.organizationId ?? "";
            // Note that each agent opened its own workspace, so the stopped one is moved into the running one's.
            yield* db.update(agentTable).set({ organizationId }).where(eq(agentTable.id, stopped));

            const session = yield* sessionOpened(running, MINUTES_LATER);
            yield* sessionOpened(stopped, OPENED);
            yield* sessionOpened(elsewhere, MINUTES_LATER);

            assert.deepEqual(
              (yield* runningAgentSandboxesOf(organizationId, SECONDS_LATER)).map((each) => [
                each.agentId,
                each.sessionId,
              ]),
              [[running, session]],
            );
          }),
      );
    });

    describe("the row a voice call keeps", () => {
      const STARTED_AT = new Date("2026-11-13T02:00:00Z");
      const LEASE_UNTIL = new Date("2026-11-13T02:13:20Z");

      const openCall = Effect.gen(function* () {
        const callerId = yield* openAccount;
        const task = yield* startTask(callerId, { name: "Invitations" });

        const started = yield* createAgent(callerId, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          descriptionSnapshot: "# Invitations\n",
          prompt: null,
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agentId = Option.getOrThrow(started).agent.id;

        const call = yield* insertVoiceCall({
          liveSessionId: `live-${randomUUID()}`,
          callerId,
          agentId,
          voice: "marin",
          startedAt: STARTED_AT,
          leaseUntil: LEASE_UNTIL,
        });

        return { callerId, call, workspaceId: task.workspaceId };
      });

      it.effect("one member never reads or ends another's call", () =>
        Effect.gen(function* () {
          const { callerId, call } = yield* openCall;
          const other = yield* openAccount;

          assert.equal(Option.isNone(yield* readVoiceCall(other, call.id)), true);
          assert.equal(yield* deleteVoiceCall(other, call.id), false);

          const read = Option.getOrThrow(yield* readVoiceCall(callerId, call.id));
          assert.equal(read.agentId, call.agentId);
          assert.equal(read.leaseEpoch, 1);
          assert.equal(read.toldSeq, null);

          assert.equal(yield* deleteVoiceCall(callerId, call.id), true);
          assert.equal(Option.isNone(yield* readVoiceCall(callerId, call.id)), true);
        }),
      );

      it.effect(
        "a teammate reads the calls standing on the agent, and no one outside its workspace",
        () =>
          Effect.gen(function* () {
            const { callerId, call, workspaceId } = yield* openCall;
            const teammate = yield* openAccount;
            yield* joinWorkspace(workspaceId, teammate);
            const outsider = yield* openAccount;

            assert.deepEqual(yield* listStandingVoiceCalls(teammate, call.agentId), [
              { id: call.id, callerId, startedAt: STARTED_AT },
            ]);

            assert.deepEqual(yield* listStandingVoiceCalls(outsider, call.agentId), []);

            yield* deleteVoiceCall(callerId, call.id);
            assert.deepEqual(yield* listStandingVoiceCalls(teammate, call.agentId), []);
          }),
      );
    });

    describe("a run's agents", () => {
      /** A workspace the account owns, as the organization plugin would leave the rows. */
      const openWorkspace = (userId: string) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const organizationId = randomUUID();
          const now = yield* DateTime.nowAsDate;
          yield* db.insert(organization).values({
            id: organizationId,
            name: "Test Workspace",
            slug: `workspace-${organizationId}`,
            createdAt: now,
          });
          yield* db
            .insert(member)
            .values({ id: randomUUID(), organizationId, userId, role: "owner", createdAt: now });

          return organizationId;
        });

      it.effect(
        "a run reads every agent that names it, oldest first, and an account outside its workspace reads none",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const outsider = yield* openAccount;
            yield* openWorkspace(outsider);
            const organizationId = yield* openWorkspace(owner);

            const made = Option.getOrThrow(
              yield* createAutomation(owner, {
                organizationId,
                repositories: ["acme/api"],
                name: "Triage new issues",
                trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
                action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage the new issues." },
                guards: AUTOMATION_DEFAULT_GUARDS,
                nextRunAt: null,
                webhookSecretHash: null,
              }),
            );

            const runOf = (dedupeKey: string) =>
              Effect.map(
                recordAutomationRun(made, {
                  dedupeKey,
                  firing: { kind: AUTOMATION_FIRING.MANUAL },
                  firedAt: new Date(),
                }),
                (recorded) => Option.getOrThrow(recorded).id,
              );

            const { id: taskId } = yield* createTask(owner, { organizationId, name: "Triage" });

            const agentOf = (title: string, automationRunId: string) =>
              Effect.map(
                createAgent(owner, {
                  taskId,
                  descriptionSnapshot: null,
                  prompt: "Triage the new issues.",
                  automationId: made.id,
                  automationRunId,
                  title,
                  idempotencyKey: randomUUID(),
                  model: "anthropic/claude-opus-5.5",
                  effort: "high",
                  repository: "acme/api",
                  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
                }),
                (started) => Option.getOrThrow(started).agent.id,
              );

            const run = yield* runOf("manual-1");
            const otherRun = yield* runOf("manual-2");
            const first = yield* agentOf("Triage run", run);
            const second = yield* agentOf("Fix the flaky test", run);
            const elsewhere = yield* agentOf("Another run", otherRun);
            // Each row gets a start instant of its own, so the order does not hang on the clock's resolution.
            const db = yield* Database;

            const startedAt = (agentId: string, createdAt: string) =>
              db
                .update(agentTable)
                .set({ createdAt: new Date(createdAt) })
                .where(eq(agentTable.id, agentId));

            yield* startedAt(second, "2026-10-30T10:05:00Z");
            yield* startedAt(first, "2026-10-30T10:00:00Z");
            yield* startedAt(elsewhere, "2026-10-30T09:00:00Z");

            const read = yield* readRunAgents(owner, run);
            assert.deepEqual(
              read.map((agent) => [agent.id, agent.title]),
              [
                [first, "Triage run"],
                [second, "Fix the flaky test"],
              ],
            );
            assert.deepEqual(yield* readRunAgents(outsider, run), []);
          }),
      );
    });

    describe("a reply button", () => {
      const NOW = new Date("2026-11-10T12:00:00Z");

      const START = {
        kind: REPLY_BUTTON_ACTION.START,
        prompt: "Send the invite email through the mail provider.",
      } as const;

      it.effect("is read and pressed by a member of its workspace, and by no one outside it", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const stranger = yield* openAccount;
          const workspace = yield* openWorkspace(owner);
          yield* openWorkspace(stranger);
          const agentId = yield* openAgentOnOwnTask(owner, workspace);
          const buttonId = yield* makeReplyButton(agentId, "Wire up the invite email", START, NOW);

          const read = Option.getOrThrow(yield* readReplyButton(owner, buttonId));
          assert.deepEqual(
            { agentId: read.agentId, label: read.label, action: read.action },
            { agentId, label: "Wire up the invite email", action: START },
          );
          assert.equal(Option.isNone(yield* readReplyButton(stranger, buttonId)), true);
          assert.equal(yield* claimReplyButtonPress(buttonId, stranger, NOW), undefined);
        }),
      );
    });
  },
);
