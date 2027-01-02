import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "@effect/vitest";
import { APPROVAL_STATUS } from "@repo/features/agent-approval-wire";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import {
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
  type PullRequestState,
} from "@repo/features/agent-wire";
import { ROUNDS_MODE } from "@repo/features/chief-of-staff-rounds";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { UNTITLED_TASK_NAME } from "@repo/features/task-wire";
import { RUN_EVENT, RUN_TURN_ORIGIN, TURN_TRIGGER } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { TURN_STATUS } from "@repo/wire";
import { MANAGER_BACKGROUND_KIND, type ManagerBackground } from "@repo/wire/agents";
import { and, asc, eq, sql } from "drizzle-orm";
import { Clock, DateTime, Effect, Exit, Option, Result } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { READ_STATE_TARGET } from "../../read-state-vocabulary.js";
import { agentTable } from "../../schemas/agent.js";
import { agentApproval } from "../../schemas/agent-approval.js";
import { agentRepository } from "../../schemas/agent-repository.js";
import { member, organization, user } from "../../schemas/auth.js";
import { follower } from "../../schemas/follower.js";
import { githubPersonalToken } from "../../schemas/github-personal-token.js";
import { conversations, turns } from "../../schemas/storage.js";
import { task } from "../../schemas/task.js";
import { userPin } from "../../schemas/user-pin.js";
import {
  CONVERSATION_KIND,
  CONVERSATION_RUNTIME,
  type ConversationDelegation,
  FOLLOWER_TARGET,
  MESSAGE_SENDER,
} from "../../storage-vocabulary.js";
import {
  asMember,
  createTask,
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  migrationStatements,
  openAccount,
  openChiefOfStaff,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
  pendingApprovalsOf,
  startTask,
} from "../../testing/index.js";
import { answerApproval, readApproval, recordApprovalAsked } from "../agent-approvals.js";
import { type BrowserTabAction, readBrowserTab, upsertBrowserTab } from "../agent-browser-tabs.js";
import { followAgent, setAgentFollowerMachines, unfollowAgent } from "../agent-follower-store.js";
import {
  readAgentPullRequests,
  readTaskPullRequests,
  recordAgentPullRequests,
} from "../agent-pull-requests.js";
import { readAgentRepositories, recordAgentRepositoryHead } from "../agent-repositories.js";
import {
  type AgentRunnerRecord,
  readAgentRunnerRecord,
  writeAgentRunnerRecord,
} from "../agent-runner-record.js";
import { recordAgentSandboxOpen, runningAgentSandboxesOf } from "../agent-sandboxes.js";
import { adoptedSessionSandbox } from "../agent-session-sandboxes.js";
import {
  type Agent,
  ARCHIVED_AGENTS,
  archiveAgentCommitted,
  createAgent,
  delegationStartsOf,
  delegationsOf,
  delegationTitlesOf,
  deleteAgent,
  listPublishedAgentsById,
  listVisibleAgentsByIdPrefix,
  listWorkspaceAgents,
  managerInstructionsOf,
  type NewAgent,
  type NewAgentRepository,
  pinAgentCommitted,
  readAgent,
  readAgentHeaderOfConversation,
  readAgentOfConversation,
  readAgentRouting,
  readDelegation,
  readMessageableAgent,
  readNativeHanded,
  readRunnerTokenConversation,
  readVisibleAgent,
  readVisibleAgentWorkspace,
  recordAgentNativeSession,
  recordAgentRunnerToken,
  recordConversationRuntime,
  recordNativeHanded,
  renameAgentCommitted,
  taskNamesOf,
  updateAgentBranch,
  updateAgentTargetDevice,
  updateManagerBackgroundCommitted,
  updateManagerInstructionsCommitted,
  updateManagerPersonalNameCommitted,
} from "../agent-store.js";
import {
  readRoundState,
  roundChangedSince,
  roundsDueBy,
  roundsOfMember,
  writeRoundState,
} from "../chief-of-staff-rounds.js";
import { registerDevice } from "../device-store.js";
import { recordRepositoryReads, unaskedTokenRepositories } from "../github-repository-reads.js";
import { openToEveryone } from "../manager-everyone-store.js";
import { stampMessaged } from "../presence-store.js";
import { markTargetUnread, readReadState } from "../read-state.js";
import { readTaskCounts } from "../task-counts.js";
import { releaseConversationWaitedTurns } from "../turn-state.js";
import { endVoiceCall, insertVoiceCall, listStandingVoiceCalls } from "../voice-calls.js";
import { addWorkspaceTokenRepositories } from "../workspace-token-repository-store.js";
import { type ConversationTarget, storeWriter } from "../writer.js";

const FIXTURE_PROVIDER = "fixture-provider";
const WASH: ManagerBackground = { kind: MANAGER_BACKGROUND_KIND.WASH };
const AURORA: ManagerBackground = { kind: MANAGER_BACKGROUND_KIND.AURORA };

it.layer(getTestDB())(
  "an agent and its conversation, which no account outside its reach reads or writes",
  (it) => {
    describe("the coding-agent store", () => {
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
          readonly kind?: (typeof AGENT_KIND)[keyof typeof AGENT_KIND];
        } = {},
      ) =>
        Effect.gen(function* () {
          const db = yield* Database;
          const id = randomUUID();
          const conversationId = randomUUID();
          yield* db
            .insert(conversations)
            .values({ id: conversationId, userId, kind: CONVERSATION_KIND.AGENT });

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
            ...(patch.kind === undefined ? undefined : { kind: patch.kind }),
            effort: "high",
            prompt: "Sweep the flaky tests.",
            repository: patch.repository ?? "acme/api",
            idempotencyKey: randomUUID(),
            ...(patch.createdAt === undefined ? undefined : { createdAt: patch.createdAt }),
          });

          if (patch.kind === AGENT_KIND.MANAGER) yield* openToEveryone(id);

          return { agentId: id, conversationId, taskId };
        });

      describe("a Manager's instructions read and written by id", () => {
        it.effect(
          "a teammate reads a Manager's instructions, never a coding agent's, and an account outside the workspace reads none",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              yield* openWorkspace(outsider);
              const manager = yield* openManagerAgent(starter, workspace);
              yield* updateManagerInstructionsCommitted(
                yield* memberDb(starter),
                manager.id,
                "You own billing.",
              );
              const coder = yield* workspaceAgent(starter, workspace);
              const asked = [manager.id, coder.agentId];

              assert.deepEqual(
                [...(yield* managerInstructionsOf(yield* memberDb(teammate), asked))],
                [
                  [
                    manager.id,
                    { instructions: "You own billing.", managerRole: null, managerTemplate: null },
                  ],
                ],
              );
              assert.equal(
                (yield* managerInstructionsOf(yield* memberDb(outsider), asked)).size,
                0,
              );
            }),
        );

        it.effect(
          "a teammate who is no admin rewrites a Manager's instructions, while an account outside the workspace rewrites none and a teammate neither reads nor rewrites another member's Chief of Staff's",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              yield* openWorkspace(outsider);
              const manager = yield* openManagerAgent(starter, workspace);
              const chief = yield* openChiefOfStaff(starter, workspace);
              yield* updateManagerInstructionsCommitted(
                yield* memberDb(starter),
                manager.id,
                "You own billing.",
              );
              yield* updateManagerInstructionsCommitted(
                yield* memberDb(starter),
                chief.id,
                "Keep my week.",
              );

              const wrote = (userId: string, agentId: string, instructions: string) =>
                Effect.map(
                  Effect.flatMap(memberDb(userId), (db) =>
                    updateManagerInstructionsCommitted(db, agentId, instructions),
                  ),
                  (row) => Option.isSome(row),
                );

              const standing = (agentId: string) =>
                Effect.map(
                  Effect.flatMap(memberDb(starter), (db) => managerInstructionsOf(db, [agentId])),
                  (read) => read.get(agentId)?.instructions,
                );

              assert.deepEqual(
                {
                  wrote: [
                    yield* wrote(teammate, manager.id, "You own billing and refunds."),
                    yield* wrote(outsider, manager.id, "You own nothing."),
                    yield* wrote(teammate, chief.id, "Keep the teammate's week."),
                  ],
                  chiefReadByTeammate: (yield* managerInstructionsOf(yield* memberDb(teammate), [
                    chief.id,
                  ])).size,
                  standing: [yield* standing(manager.id), yield* standing(chief.id)],
                },
                {
                  wrote: [true, false, false],
                  chiefReadByTeammate: 0,
                  standing: ["You own billing and refunds.", "Keep my week."],
                },
              );
            }),
        );
      });

      describe("a Manager's personal name", () => {
        it.effect(
          "starts unset, is kept trimmed beside the title, and clears on null or blank",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const manager = yield* openManagerAgent(owner);
              const db = yield* memberDb(owner);
              yield* renameAgentCommitted(db, manager.id, "Release manager");

              const kept = (personalName: string | null) =>
                Effect.gen(function* () {
                  yield* updateManagerPersonalNameCommitted({
                    db,
                    agentId: manager.id,
                    personalName,
                  });
                  const read = Option.getOrThrow(yield* readAgent(owner, manager.id));

                  return [read.title, read.personalName];
                });

              const longest = "a".repeat(AGENT_BOUNDS.MAX_TITLE_CHARS);

              assert.equal(manager.personalName, null);
              assert.deepEqual(yield* kept("  Ada "), ["Release manager", "Ada"]);
              assert.deepEqual(yield* kept("Grace"), ["Release manager", "Grace"]);
              assert.deepEqual(yield* kept(null), ["Release manager", null]);
              assert.deepEqual(yield* kept(` ${longest} `), ["Release manager", longest]);
              assert.ok(Exit.isFailure(yield* Effect.exit(kept(`${longest}a`))));
              assert.deepEqual(yield* kept("   "), ["Release manager", null]);
            }),
        );

        it.effect(
          "a teammate changes a Manager's, while an account outside the workspace neither reads nor changes it, a teammate never another member's Chief of Staff's, and a coding agent takes none",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              yield* openWorkspace(outsider);
              const manager = yield* openManagerAgent(starter, workspace);
              const chief = yield* openChiefOfStaff(starter, workspace);
              const coder = yield* workspaceAgent(starter, workspace);

              const wrote = (userId: string, agentId: string, personalName: string | null) =>
                Effect.map(
                  Effect.flatMap(memberDb(userId), (db) =>
                    updateManagerPersonalNameCommitted({ db, agentId, personalName }),
                  ),
                  Option.isSome,
                );

              const read = (userId: string, agentId: string) =>
                Effect.map(
                  readAgent(userId, agentId),
                  Option.map((agent) => agent.personalName),
                );

              assert.deepEqual(
                [
                  yield* wrote(teammate, manager.id, "Ada"),
                  yield* wrote(starter, chief.id, "Grace"),
                  yield* wrote(outsider, manager.id, "Taken"),
                  yield* wrote(outsider, manager.id, null),
                  yield* wrote(teammate, chief.id, "Taken"),
                  yield* wrote(starter, coder.agentId, "Taken"),
                ],
                [true, true, false, false, false, false],
              );
              assert.deepEqual(yield* read(starter, manager.id), Option.some("Ada"));
              assert.deepEqual(yield* read(starter, chief.id), Option.some("Grace"));
              assert.deepEqual(yield* read(starter, coder.agentId), Option.some(null));
              assert.deepEqual(yield* read(outsider, manager.id), Option.none());
              assert.deepEqual(yield* read(teammate, chief.id), Option.none());
            }),
        );
      });

      describe("a manager's background", () => {
        it.effect("starts unset, is kept, clears on null, and reads an unknown kind as none", () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const manager = yield* openManagerAgent(owner);
            const db = yield* memberDb(owner);

            const read = Effect.map(
              readAgent(owner, manager.id),
              (agent) => Option.getOrThrow(agent).background,
            );

            const kept = (background: ManagerBackground | null) =>
              Effect.andThen(
                updateManagerBackgroundCommitted({ db, agentId: manager.id, background }),
                read,
              );

            assert.equal(manager.background, null);
            assert.deepEqual(yield* kept(WASH), WASH);
            assert.deepEqual(yield* kept(AURORA), AURORA);
            assert.equal(yield* kept(null), null);

            yield* Database.use((database) =>
              database
                .update(agentTable)
                .set({ background: sql`'{"kind":"later"}'::jsonb` })
                .where(eq(agentTable.id, manager.id)),
            );
            assert.equal(yield* read, null);
          }),
        );

        it.effect(
          "a teammate changes a manager's, while an account outside the workspace neither reads nor changes it, a teammate never another member's Chief of Staff's, and a coding agent takes none",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              yield* openWorkspace(outsider);
              const manager = yield* openManagerAgent(starter, workspace);
              const chief = yield* openChiefOfStaff(starter, workspace);
              const coder = yield* workspaceAgent(starter, workspace);

              const wrote = (
                userId: string,
                agentId: string,
                background: ManagerBackground | null,
              ) =>
                Effect.map(
                  Effect.flatMap(memberDb(userId), (db) =>
                    updateManagerBackgroundCommitted({ db, agentId, background }),
                  ),
                  Option.isSome,
                );

              const read = (userId: string, agentId: string) =>
                Effect.map(
                  readAgent(userId, agentId),
                  Option.map((agent) => agent.background),
                );

              assert.deepEqual(
                [
                  yield* wrote(teammate, manager.id, WASH),
                  yield* wrote(starter, chief.id, AURORA),
                  yield* wrote(outsider, manager.id, AURORA),
                  yield* wrote(outsider, manager.id, null),
                  yield* wrote(teammate, chief.id, WASH),
                  yield* wrote(starter, coder.agentId, WASH),
                ],
                [true, true, false, false, false, false],
              );
              assert.deepEqual(yield* read(starter, manager.id), Option.some(WASH));
              assert.deepEqual(yield* read(starter, chief.id), Option.some(AURORA));
              assert.deepEqual(yield* read(starter, coder.agentId), Option.some(null));
              assert.deepEqual(yield* read(outsider, manager.id), Option.none());
              assert.deepEqual(yield* read(teammate, chief.id), Option.none());
            }),
        );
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
              yield* archiveAgentCommitted(yield* memberDb(starter), second.agentId, true);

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
          "a member's Chief of Staff is read, listed, found by its id's start, and handed a message by its id by that member alone",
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
                    found(yield* readMessageableAgent(ada, chief.id)),
                    found(yield* readMessageableAgent(dean, chief.id)),
                    found(yield* readMessageableAgent(outsider, chief.id)),
                  ],
                },
                {
                  read: [Option.some(chief.id), Option.none(), Option.none()],
                  listed: [[chief.id], []],
                  byPrefix: [1, 0],
                  messageable: [Option.some(chief.id), Option.none(), Option.none()],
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
      describe("the coding-agent store's start under a chosen id", () => {
        it.effect(
          "an agent started under an id its starter chose answers the starter's retry, and refuses a teammate as taken",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              const id = randomUUID();

              const startedBy = (userId: string) =>
                createAgent(userId, {
                  id,
                  taskId: null,
                  workspaceId: workspace,
                  descriptionSnapshot: null,
                  prompt: "Sweep the flaky tests.",
                  idempotencyKey: randomUUID(),
                  model: "anthropic/claude-opus-5.5",
                  effort: "high",
                  repository: null,
                  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
                });

              const made = Option.getOrThrow(yield* startedBy(starter));
              const again = Option.getOrThrow(yield* startedBy(starter));
              const refused = yield* Effect.flip(startedBy(teammate));

              assert.deepEqual(
                [made.agent.id, made.created, again.agent.id, again.created, refused._tag],
                [id, true, id, false, "AgentIdTaken"],
              );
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
                    archived: ARCHIVED_AGENTS.INCLUDE,
                    limit: 10,
                  }),
                ),
                [newest.agentId, archived.agentId, web.agentId, oldest.agentId],
              );
              assert.deepEqual(
                ids(
                  yield* listWorkspaceAgents(teammate, workspace, {
                    archived: ARCHIVED_AGENTS.ONLY,
                    limit: 10,
                  }),
                ),
                [archived.agentId],
              );
              assert.deepEqual(ids(yield* listWorkspaceAgents(starter, workspace, { limit: 2 })), [
                newest.agentId,
                web.agentId,
              ]);
              assert.deepEqual(yield* listWorkspaceAgents(outsider, workspace, { limit: 10 }), []);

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
                    archived: ARCHIVED_AGENTS.INCLUDE,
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
                  archived: ARCHIVED_AGENTS.INCLUDE,
                  limit: 10,
                }),
                [],
              );
            }),
        );
      });
      describe("the coding-agent store's kept pull request", () => {
        it.effect("an agent's default machine is set by a teammate of its starter", () =>
          Effect.gen(function* () {
            const starter = yield* openAccount;
            const teammate = yield* openAccount;
            const workspace = yield* openWorkspace(starter);
            yield* joinWorkspace(workspace, teammate);
            const { agentId } = yield* workspaceAgent(starter, workspace);
            const studio = randomUUID();
            yield* registerDevice(starter, { id: studio, name: "Studio", ...DEVICE_LAYOUT });

            yield* updateAgentTargetDevice(yield* memberDb(teammate), agentId, studio);

            const [row] = yield* Database.use((db) =>
              db
                .select({ target: agentTable.targetDeviceId })
                .from(agentTable)
                .where(eq(agentTable.id, agentId)),
            );

            assert.equal(row?.target, studio);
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
          "an account outside the agent's workspace reads none of its routing and writes neither its session, its bearer, its runtime, nor its payer",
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

              const wroteRuntime = yield* recordConversationRuntime(
                outsider,
                agent.id,
                CONVERSATION_RUNTIME.CLAUDE_CODE,
              );

              const theirs = { userId: outsider, conversationId: agent.conversationId };
              yield* recordNativeHanded(theirs, { task: "task-key" });

              assert.ok(Option.isNone(read));
              assert.deepEqual([wroteSession, wroteToken, wroteRuntime], [false, false, false]);
              assert.equal(yield* readNativeHanded(theirs), null);
              assert.deepEqual(yield* readNativeHanded(own), { spoken: true });
              assert.deepEqual(Option.getOrThrow(yield* readAgentRouting(starter, agent.id)), {
                runtime: CONVERSATION_RUNTIME.CODEX,
                nativeSession: "thread-1",
                runnerTokenHash: "digest-1",
                payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
                subscriptionId: null,
                pendingSwitch: null,
                createdAt: agent.createdAt,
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
                sandboxProvider: null,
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
        it.effect(
          "a conversation's agent header reads a sandbox provider this build does not know as none",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              const agent = yield* startIn(starter, workspace);
              yield* Database.use((db) =>
                db
                  .update(agentTable)
                  .set({ sandboxProvider: sql`'firecracker'` })
                  .where(eq(agentTable.id, agent.id)),
              );

              const header = yield* readAgentHeaderOfConversation(starter, agent.conversationId);

              assert.equal(Option.getOrThrow(header).sandboxProvider, null);
            }),
        );
      });
      describe("the coding-agent store's workers an agent delegated to", () => {
        const DELEGATION = { model: "anthropic/claude-opus-5.5", effort: "high" };
        const createdAt = new Date("2026-10-04T12:00:00.000Z");

        const openAgent = Effect.gen(function* () {
          const userId = yield* openAccount;
          const workspace = yield* openWorkspace(userId);

          const { id: taskId } = yield* createTask(userId, {
            organizationId: workspace,
            name: "Flaky tests",
          });

          const id = yield* openTaskAgent(userId, workspace, taskId);
          const { conversationId } = Option.getOrThrow(yield* readAgent(userId, id));

          return { userId, conversationId };
        });

        const openWorker = (
          parent: ConversationTarget,
          row: Partial<typeof conversations.$inferInsert> = {},
        ) =>
          Effect.gen(function* () {
            const id = randomUUID();
            const db = yield* Database;
            yield* db.insert(conversations).values({
              id,
              userId: parent.userId,
              kind: CONVERSATION_KIND.CHILD,
              parentConversationId: parent.conversationId,
              title: "Run the tests",
              createdAt,
              ...row,
            });

            return id;
          });

        const readsOf = (parent: ConversationTarget, child: string) =>
          Effect.all({
            one: readDelegation(parent, child),
            starts: delegationStartsOf(parent, [child]),
            all: delegationsOf(parent),
            titles: delegationTitlesOf(parent),
          });

        const NOTHING = { one: Option.none(), starts: new Map(), all: [], titles: [] };

        it.effect(
          "are read under their own agent alone, never by an account of another workspace or under its agent",
          () =>
            Effect.gen(function* () {
              const own = yield* openAgent;
              const other = yield* openAgent;

              const child = yield* openWorker(own, {
                delegation: { callId: "call-8", ...DELEGATION },
              });

              assert.deepEqual(yield* readsOf(own, child), {
                one: Option.some({ ...DELEGATION, createdAt }),
                starts: new Map([[child, createdAt]]),
                all: [{ callId: "call-8", childConversationId: child, ...DELEGATION, createdAt }],
                titles: [{ callId: "call-8", title: "Run the tests" }],
              });
              assert.deepEqual(yield* readsOf(other, child), NOTHING);
              assert.deepEqual(yield* readsOf({ ...own, userId: other.userId }, child), NOTHING);
              assert.deepEqual(
                yield* readsOf({ ...other, conversationId: own.conversationId }, child),
                NOTHING,
              );
            }),
        );

        it.effect(
          "are listed by call only where one is kept, and a child no agent delegated is none",
          () =>
            Effect.gen(function* () {
              const own = yield* openAgent;

              const callless = yield* openWorker(own, {
                delegation: { callId: null, ...DELEGATION },
              });

              const undelegated = yield* openWorker(own);

              assert.deepEqual(yield* readsOf(own, callless), {
                ...NOTHING,
                one: Option.some({ ...DELEGATION, createdAt }),
                starts: new Map([[callless, createdAt]]),
              });
              assert.deepEqual(yield* readsOf(own, undelegated), NOTHING);
            }),
        );

        it.effect("fail to read where the stored delegation is not one", () =>
          Effect.gen(function* () {
            const own = yield* openAgent;
            const child = yield* openWorker(own);
            yield* Database.use((db) =>
              db
                .update(conversations)
                .set({ delegation: sql`'{"callId": "call-8", "model": "m"}'::jsonb` })
                .where(eq(conversations.id, child)),
            );

            const one = yield* Effect.result(readDelegation(own, child));
            const all = yield* Effect.result(delegationsOf(own));

            assert.deepEqual([Result.isFailure(one), Result.isFailure(all)], [true, true]);
          }),
        );

        it.effect(
          "are backfilled from agent_delegation, leaving one already moved as it stands on every run",
          () =>
            Effect.gen(function* () {
              const client = yield* SqlClient.SqlClient;
              const own = yield* openAgent;
              const kept = { callId: "call-kept", model: "kept", effort: "low" };
              const called = yield* openWorker(own);
              const callless = yield* openWorker(own);
              const moved = yield* openWorker(own, { delegation: kept });
              const undelegated = yield* openWorker(own);

              yield* client`
                insert into agent_delegation (child_conversation_id, call_id, model, effort)
                values (${called}, 'call-8', 'm', 'high'), (${callless}, null, 'm', 'high'),
                  (${moved}, 'call-9', 'm', 'high')
              `;

              const statements = yield* migrationStatements(
                "20261231183647_conversation_delegation",
              );

              const backfill = statements.filter((statement) => statement.startsWith("UPDATE"));
              assert.equal(backfill.length, 1);

              for (const _run of ["first", "second"]) {
                yield* Effect.forEach(backfill, (statement) => client.unsafe(statement));

                const rows = yield* Database.use((db) =>
                  db
                    .select({ id: conversations.id, delegation: conversations.delegation })
                    .from(conversations)
                    .where(eq(conversations.parentConversationId, own.conversationId)),
                );

                assert.deepEqual(
                  new Map(rows.map((row) => [row.id, row.delegation])),
                  new Map<string, ConversationDelegation | null>([
                    [called, { callId: "call-8", model: "m", effort: "high" }],
                    [callless, { callId: null, model: "m", effort: "high" }],
                    [moved, kept],
                    [undelegated, null],
                  ]),
                );
              }
            }),
        );
      });
      describe("the coding-agent store's delete of an agent", () => {
        it.effect(
          "a teammate's delete takes the agent and its pins, and stamps its conversation deleted; one that no longer stands stopped refuses with nothing written",
          () =>
            Effect.gen(function* () {
              const starter = yield* openAccount;
              const teammate = yield* openAccount;
              const workspace = yield* openWorkspace(starter);
              yield* joinWorkspace(workspace, teammate);
              const { agentId, conversationId } = yield* workspaceAgent(starter, workspace);
              yield* pinAgentCommitted(yield* memberDb(starter), agentId, true);
              const retired: string[][] = [];

              const guard = (stopped: boolean) => ({
                standsStopped: () => Effect.succeed(stopped),
                beforeDelete: (ids: readonly string[]) =>
                  Effect.sync(() => void retired.push([...ids])),
              });

              const refused = yield* Effect.result(
                deleteAgent(yield* memberDb(teammate), agentId, guard(false)),
              );

              assert.equal(Result.isFailure(refused) && refused.failure._tag, "TaskAgentUnstopped");
              assert.ok(Option.isSome(yield* readAgent(starter, agentId)));
              assert.deepEqual(retired, [], "a refused delete retires nothing");

              const deleted = yield* deleteAgent(yield* memberDb(teammate), agentId, guard(true));
              assert.match(Option.getOrThrow(deleted).txid, /^\d+$/u);
              assert.deepEqual(retired, [[conversationId]]);
              assert.ok(Option.isNone(yield* readAgent(starter, agentId)));
              const db = yield* Database;

              const pins = yield* db
                .select({ userId: userPin.userId })
                .from(userPin)
                .where(eq(userPin.targetId, agentId));

              const left = yield* db
                .select({ id: conversations.id })
                .from(conversations)
                .where(eq(conversations.id, conversationId));

              assert.deepEqual([pins, left], [[], []]);
              assert.ok(
                Option.isNone(yield* deleteAgent(yield* memberDb(starter), agentId, guard(true))),
              );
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
              assert.deepEqual(yield* found(owner, "weekly"), []);
              assert.deepEqual(yield* found(owner, "invite"), [titled.agentId]);
              assert.deepEqual(yield* found(owner, "GPT 5.1 Codex"), [untitled.agentId]);
              assert.deepEqual(yield* found(owner, "invitations"), [onTask.agentId]);
              assert.deepEqual(yield* found(owner, "send  INVITATIONS"), [onTask.agentId]);
              assert.deepEqual(yield* found(owner, "invitations send"), [onTask.agentId]);
              assert.deepEqual(yield* found(owner, "reminder nothing"), []);
              assert.deepEqual(yield* found(owner, "send 100%"), []);
              assert.equal((yield* found(owner, "  \t ")).length, 4);
              assert.deepEqual(yield* found(outsider, "invite"), []);
            }),
        );

        it.effect(
          "the words find a Manager by its personal name or its title, and never for an account outside its workspace",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const outsider = yield* openAccount;
              const workspace = yield* openWorkspace(owner);
              yield* openWorkspace(outsider);
              const manager = yield* openManagerAgent(owner, workspace);
              const db = yield* memberDb(owner);
              yield* renameAgentCommitted(db, manager.id, "Performance");
              yield* updateManagerPersonalNameCommitted({
                db,
                agentId: manager.id,
                personalName: "Alex",
              });

              const found = (userId: string, words: string) =>
                Effect.map(listWorkspaceAgents(userId, workspace, { words, limit: 10 }), (agents) =>
                  agents.map((agent) => agent.id),
                );

              assert.deepEqual(yield* found(owner, "alex"), [manager.id]);
              assert.deepEqual(yield* found(owner, "perf"), [manager.id]);
              assert.deepEqual(yield* found(outsider, "alex"), []);
            }),
        );

        it.effect(
          "the words find a workspace's Managers before its coding agents, so newer coding agents never crowd a Manager past the limit",
          () =>
            Effect.gen(function* () {
              const owner = yield* openAccount;
              const workspace = yield* openWorkspace(owner);

              const at = (hour: number) =>
                new Date(`2026-10-14T${String(hour).padStart(2, "0")}:00:00Z`);

              const manager = yield* workspaceAgent(owner, workspace, {
                title: "Release captain",
                kind: AGENT_KIND.MANAGER,
                createdAt: at(8),
              });

              const coders = [];

              for (const hour of [9, 10, 11]) {
                coders.push(
                  yield* workspaceAgent(owner, workspace, {
                    title: "Release",
                    createdAt: at(hour),
                  }),
                );
              }

              const first = (words: string | undefined) =>
                Effect.map(
                  listWorkspaceAgents(owner, workspace, {
                    ...(words === undefined ? undefined : { words }),
                    limit: 2,
                  }),
                  (agents) => agents.map((agent) => agent.id),
                );

              expect(yield* first("release")).toEqual([manager.agentId, coders[2]?.agentId]);
              expect(yield* first(undefined)).toEqual([coders[2]?.agentId, coders[1]?.agentId]);
            }),
        );
      });
    });

    describe("a coding agent's asks", () => {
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
          const [pending] = yield* pendingApprovalsOf(agent.id);
          assert.ok(pending !== undefined);

          assert.ok(Option.isSome(yield* readApproval(starter, agent.id, pending.id)));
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

      it.effect("another account never releases an agent's turn from its usage limit's wait", () =>
        Effect.gen(function* () {
          const { outsider, target, turnId } = yield* openRunningAgent;
          const at = new Date(yield* Clock.currentTimeMillis);
          const waitsUntil = new Date(at.getTime() + 3_600_000);

          yield* Database.use((db) =>
            db
              .update(turns)
              .set({ status: TURN_STATUS.PAUSED, waitsUntil })
              .where(eq(turns.id, turnId)),
          );

          assert.deepEqual(
            yield* releaseConversationWaitedTurns({ ...target, userId: outsider }, at),
            [],
          );

          const released = yield* releaseConversationWaitedTurns(target, at);

          assert.deepEqual(
            released.map((turn) => turn.turnId),
            [turnId],
          );
        }),
      );
    });

    describe("an agent's Browser tabs", () => {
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

        return { starter, teammate, outsider, taskId: started.id, agent };
      });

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
        "a task's tab is read by a member who reaches it, with the agent whose browser holds it, and by no one else",
        () =>
          Effect.gen(function* () {
            const { starter, teammate, outsider, taskId, agent } = yield* openTask;

            const coders = yield* upsertBrowserTab(
              action(agent.conversationId, "target-1", "http://localhost:3000/"),
            );

            assert.ok(
              Option.isNone(
                yield* readBrowserTab(yield* memberDb(outsider), { taskId }, coders.id),
              ),
            );

            const read = Option.getOrThrow(
              yield* readBrowserTab(yield* memberDb(teammate), { taskId }, coders.id),
            );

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

            assert.ok(
              Option.isSome(yield* readBrowserTab(yield* memberDb(starter), place, tab.id)),
            );
            assert.ok(
              Option.isNone(yield* readBrowserTab(yield* memberDb(teammate), place, tab.id)),
            );
          }),
      );
    });

    describe("the members following a Manager", () => {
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

      it.effect(
        "an account outside the Manager's workspace writes no followers, and no outsider follows",
        () =>
          Effect.gen(function* () {
            const { charles, dean, mallory, managerId } = yield* openWorkspaces;
            yield* followAgent(yield* memberDb(charles), {
              agentId: managerId,
              followerId: dean,
              machines: true,
            });

            const outsiderAdds = yield* followAgent(yield* memberDb(mallory), {
              agentId: managerId,
              followerId: mallory,
              machines: true,
            });

            const outsiderAdded = yield* followAgent(yield* memberDb(charles), {
              agentId: managerId,
              followerId: mallory,
              machines: true,
            });

            assert.deepEqual([outsiderAdds, outsiderAdded], [Option.none(), Option.none()]);
            assert.deepEqual(
              yield* unfollowAgent(yield* memberDb(mallory), managerId, dean),
              Option.none(),
            );
            assert.deepEqual(
              yield* setAgentFollowerMachines(yield* memberDb(mallory), managerId, true),
              Option.none(),
            );
          }),
      );

      it.effect("a member adds no teammate to their Chief of Staff", () =>
        Effect.gen(function* () {
          const { charles, dean, workspace } = yield* openWorkspaces;
          const chief = yield* openChiefOfStaff(charles, workspace);

          const added = yield* followAgent(yield* memberDb(charles), {
            agentId: chief.id,
            followerId: dean,
            machines: false,
          });

          assert.deepEqual(added, Option.none());
        }),
      );
    });

    describe("the pull requests an agent opened", () => {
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
        failedChecks: [],
      });

      const statesOf = (userId: string, agentId: string) =>
        Effect.map(
          asMember(userId, (db) => readAgentPullRequests(db, agentId)),
          (rows) => rows.map(({ pullRequest }) => [pullRequest.number, pullRequest.state]),
        );

      it.effect("are neither read nor written by an account outside the agent's workspace", () =>
        Effect.gen(function* () {
          const dean = yield* openAccount;
          const outsider = yield* openAccount;
          const agentId = yield* openAgent(dean, yield* openWorkspace(dean));
          yield* recordAgentPullRequests(yield* memberDb(dean), agentId, [
            read(41, PULL_REQUEST_STATE.OPEN),
          ]);

          const written = yield* recordAgentPullRequests(yield* memberDb(outsider), agentId, [
            read(42, PULL_REQUEST_STATE.MERGED),
          ]);

          assert.equal(written, 0);
          assert.deepEqual(yield* readAgentPullRequests(yield* memberDb(outsider), agentId), []);
          const { taskId } = Option.getOrThrow(yield* readAgent(dean, agentId));
          assert.ok(taskId !== null);
          assert.equal((yield* readTaskPullRequests(yield* memberDb(dean), taskId)).length, 1);
          assert.deepEqual(yield* readTaskPullRequests(yield* memberDb(outsider), taskId), []);
          assert.deepEqual((yield* readTaskCounts(yield* memberDb(dean), [taskId])).get(taskId), {
            openPrCount: 1,
            activeAgentCount: 0,
          });
          assert.equal((yield* readTaskCounts(yield* memberDb(outsider), [taskId])).size, 0);
          assert.deepEqual(yield* statesOf(dean, agentId), [[41, PULL_REQUEST_STATE.OPEN]]);
        }),
      );
    });

    describe("the repositories an agent works in", () => {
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

      it.effect("are neither read nor added to by an account outside the agent's workspace", () =>
        Effect.gen(function* () {
          const owner = yield* openAccount;
          const other = yield* openAccount;
          const workspace = yield* openWorkspace(owner);

          const agentId = yield* startedIn(owner, workspace, "acme/api", [
            { repository: "acme/web" },
          ]);

          const before = yield* readAgentRepositories(owner, agentId);
          yield* recordAgentRepositoryHead(other, agentId, "acme/web", "agent/taken");
          yield* recordAgentRepositoryHead(other, agentId, "acme/docs", "agent/taken");

          assert.deepEqual(yield* readAgentRepositories(other, agentId), []);
          assert.deepEqual(yield* readAgentRepositories(owner, agentId), before);
        }),
      );

      it.effect(
        "none of its own, keep a teammate out until they read every connected repository only a member's token reaches",
        () =>
          Effect.gen(function* () {
            const owner = yield* openAccount;
            const teammate = yield* openAccount;
            const workspace = yield* openWorkspace(owner);
            yield* joinWorkspace(workspace, teammate);
            const { id: manager } = yield* openManagerAgent(owner, workspace);

            const agents = {
              manager,
              first: yield* startedIn(owner, workspace, "acme/api", [{ repository: "acme/web" }]),
              none: yield* startedIn(owner, workspace, null),
            };

            const seenBy = (userId: string) =>
              Effect.all({
                manager: Effect.map(readVisibleAgent(userId, agents.manager), Option.isSome),
                first: Effect.map(readVisibleAgent(userId, agents.first), Option.isSome),
                none: Effect.map(readVisibleAgent(userId, agents.none), Option.isSome),
              });

            const all = { manager: true, first: true, none: true };
            const guarded = { ...all, none: false };
            const now = new Date();
            const ownerDb = yield* memberDb(owner);
            const teammateDb = yield* memberDb(teammate);

            const reads = (repository: string) =>
              recordRepositoryReads(teammateDb, "sealed", [{ repository, readable: true }], now);

            assert.deepEqual(yield* seenBy(teammate), all);
            yield* addWorkspaceTokenRepositories(
              ownerDb,
              workspace,
              ["acme/Secret", "acme/vault"],
              now,
            );
            assert.deepEqual(yield* seenBy(owner), all);
            assert.deepEqual(yield* seenBy(teammate), guarded);
            assert.deepEqual([...(yield* unaskedTokenRepositories(teammateDb, now))].sort(), [
              "acme/secret",
              "acme/vault",
            ]);

            yield* Database.use((db) =>
              db.insert(githubPersonalToken).values({
                userId: teammate,
                keyVersion: 1,
                sealedDataKey: "sealed",
                sealedToken: "sealed",
                hint: "hint",
                githubUserId: "1",
                githubLogin: "teammate",
                status: GITHUB_TOKEN_STATUS.VERIFIED,
                statusAt: now,
                createdAt: now,
              }),
            );
            yield* reads("acme/secret");
            assert.deepEqual(yield* seenBy(teammate), guarded);

            yield* reads("acme/vault");
            assert.deepEqual(yield* seenBy(teammate), all);
          }),
      );

      it.effect("hold the first at position 0, from its start or from the backfill", () =>
        Effect.gen(function* () {
          const client = yield* SqlClient.SqlClient;
          const owner = yield* openAccount;
          const workspace = yield* openWorkspace(owner);

          const agentId = yield* startedIn(owner, workspace, "acme/api", [
            { repository: "acme/web" },
          ]);

          const none = yield* startedIn(owner, workspace, null);
          yield* updateAgentBranch(owner, agentId, "agent/bump");

          const rowsOf = (id: string) =>
            Database.use((db) =>
              db
                .select({
                  position: agentRepository.position,
                  repository: agentRepository.repository,
                  baseBranch: agentRepository.baseBranch,
                  headBranch: agentRepository.headBranch,
                })
                .from(agentRepository)
                .where(eq(agentRepository.agentId, id))
                .orderBy(asc(agentRepository.position)),
            );

          const rows = [
            {
              position: 0,
              repository: "acme/api",
              baseBranch: "release",
              headBranch: "agent/bump",
            },
            { position: 1, repository: "acme/web", baseBranch: null, headBranch: null },
          ];

          assert.deepEqual(yield* rowsOf(agentId), rows);

          yield* Database.use((db) =>
            db
              .delete(agentRepository)
              .where(and(eq(agentRepository.agentId, agentId), eq(agentRepository.position, 0))),
          );

          const statements = yield* migrationStatements("20261225220804_agent_repository_primary");

          yield* Effect.forEach(statements, (statement) => client.unsafe(statement));

          assert.deepEqual(yield* rowsOf(agentId), rows);
          assert.deepEqual(yield* rowsOf(none), []);
          assert.deepEqual(
            (yield* readAgentRepositories(owner, agentId)).map((each) => each.repository),
            ["acme/api", "acme/web"],
          );
        }),
      );

      it.effect("leave a manager made in some once its migration runs, and no coding agent", () =>
        Effect.gen(function* () {
          const client = yield* SqlClient.SqlClient;
          const owner = yield* openAccount;
          const workspace = yield* openWorkspace(owner);
          const held = ["acme/api", "acme/web"];

          const coder = yield* startedIn(owner, workspace, "acme/api", [
            { repository: "acme/web" },
          ]);

          const manager = yield* startedIn(owner, workspace, "acme/api", [
            { repository: "acme/web" },
          ]);

          yield* Database.use((db) =>
            db
              .update(agentTable)
              .set({ kind: AGENT_KIND.MANAGER })
              .where(eq(agentTable.id, manager)),
          );

          const named = (id: string) =>
            Effect.map(
              Database.use((db) =>
                db
                  .select({ repository: agentRepository.repository })
                  .from(agentRepository)
                  .where(eq(agentRepository.agentId, id))
                  .orderBy(asc(agentRepository.position)),
              ),
              (rows) => rows.map((each) => each.repository),
            );

          assert.deepEqual(yield* named(manager), held);

          const statements = yield* migrationStatements(
            "20270102021244_manager_repositories_clear",
          );

          for (const _run of ["first", "second"]) {
            yield* Effect.forEach(statements, (statement) => client.unsafe(statement));

            assert.deepEqual(yield* named(manager), []);
            assert.deepEqual(yield* named(coder), held);
          }
        }),
      );
    });

    describe("a cloud agent's runner record", () => {
      const SESSION = "claude-code-0000019a5c3e-session";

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
          const instanceId = `m_${randomUUID()}`;
          yield* adoptedSessionSandbox(
            { sessionId, agentId, recordedAt: at },
            { provider: FIXTURE_PROVIDER, namespace: "", instanceId },
          );
          yield* recordAgentSandboxOpen(agentId, useAt(instanceId, at));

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

        const call = yield* insertVoiceCall(yield* memberDb(callerId), {
          liveSessionId: `live-${randomUUID()}`,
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

          assert.deepEqual(yield* listStandingVoiceCalls(other, call.agentId), []);
          assert.equal(yield* endVoiceCall(other, call.id), false);
          assert.equal((yield* listStandingVoiceCalls(callerId, call.agentId)).length, 1);

          assert.equal(yield* endVoiceCall(callerId, call.id), true);
          assert.deepEqual(yield* listStandingVoiceCalls(callerId, call.agentId), []);
        }),
      );

      it.effect(
        "a teammate reads the calls standing on the agent until the function holding them is over, and no one outside its workspace",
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

            yield* TestClock.setTime(LEASE_UNTIL.getTime());
            assert.deepEqual(yield* listStandingVoiceCalls(teammate, call.agentId), []);
          }),
      );

      it.effect(
        "ending a call clears its blank agent away once an abandoned call's time is over, not before",
        () =>
          Effect.gen(function* () {
            const { callerId, call } = yield* openCall;
            const db = yield* Database;
            const member = yield* memberDb(callerId);

            const ofAgent = eq(agentTable.id, call.agentId);
            yield* db.update(agentTable).set({ descriptionSnapshot: null }).where(ofAgent);
            yield* db.insert(follower).values({
              targetKind: FOLLOWER_TARGET.AGENT,
              targetId: call.agentId,
              userId: callerId,
            });

            const endedAt = (now: Date) =>
              Effect.gen(function* () {
                yield* TestClock.setTime(now.getTime());

                const later = yield* insertVoiceCall(member, {
                  liveSessionId: `live-${randomUUID()}`,
                  agentId: call.agentId,
                  voice: "marin",
                  startedAt: now,
                  leaseUntil: new Date(now.getTime() + 60_000),
                });

                yield* endVoiceCall(callerId, later.id);

                return yield* db.select({ id: agentTable.id }).from(agentTable).where(ofAgent);
              });

            assert.deepEqual(yield* endedAt(STARTED_AT), [{ id: call.agentId }]);
            assert.deepEqual(yield* endedAt(LEASE_UNTIL), []);
            assert.deepEqual(
              yield* db.select().from(follower).where(eq(follower.targetId, call.agentId)),
              [],
            );
          }),
      );

      it.effect(
        "a blank task cleared away with its call takes every reader's mark, and one that stays keeps them",
        () =>
          Effect.gen(function* () {
            const db = yield* Database;
            const reader = yield* memberDb(yield* openAccount);

            const markLeft = (name: string) =>
              Effect.gen(function* () {
                const { callerId, call } = yield* openCall;
                const ofAgent = eq(agentTable.id, call.agentId);

                const [agent] = yield* db
                  .update(agentTable)
                  .set({ descriptionSnapshot: null })
                  .where(ofAgent)
                  .returning({ taskId: agentTable.taskId });

                const id = agent?.taskId ?? assert.fail("the call's agent is on no task");
                yield* db.update(task).set({ name }).where(eq(task.id, id));
                const target = { kind: READ_STATE_TARGET.TASK, id };
                yield* markTargetUnread(reader, target);
                yield* endVoiceCall(callerId, call.id);

                const standing = yield* db.select().from(task).where(eq(task.id, id));
                const { markedUnread } = yield* readReadState(reader, target);

                return { tasks: standing.length, markedUnread };
              });

            assert.deepEqual(yield* markLeft(UNTITLED_TASK_NAME), {
              tasks: 0,
              markedUnread: false,
            });
            assert.deepEqual(yield* markLeft("Invitations"), { tasks: 1, markedUnread: true });
          }),
      );
    });

    describe("a Chief of Staff's round clock", () => {
      it.effect(
        "only the member a Chief of Staff serves reads or writes its rounds, and no other agent keeps any",
        () =>
          Effect.gen(function* () {
            const ada = yield* openAccount;
            const dean = yield* openAccount;
            const workspace = yield* openWorkspace(ada);
            yield* joinWorkspace(workspace, dean);
            const chief = yield* openChiefOfStaff(ada, workspace);
            const deansChief = yield* openChiefOfStaff(dean, workspace);
            const manager = yield* openManagerAgent(ada, workspace);
            const due = new Date("2026-12-14T13:00:00Z");
            yield* TestClock.adjust("1 second");
            yield* stampMessaged(ada);

            const kept = (userId: string, agentId: string) =>
              Effect.map(
                readRoundState(userId, agentId),
                Option.map((state) => state.quietStreak),
              );

            const wrote = (userId: string, agentId: string, quietStreak: number) =>
              Effect.map(
                writeRoundState(userId, agentId, { quietStreak, nextRoundAt: due }),
                Option.isSome,
              );

            assert.deepEqual(
              {
                wrote: [
                  yield* wrote(ada, chief.id, 1),
                  yield* wrote(dean, chief.id, 2),
                  yield* wrote(ada, deansChief.id, 2),
                  yield* wrote(ada, manager.id, 2),
                ],
                read: [
                  yield* kept(ada, chief.id),
                  yield* kept(dean, chief.id),
                  yield* kept(ada, manager.id),
                ],
                mode: Option.map(yield* readRoundState(ada, chief.id), (state) => state.mode),
                due: (yield* roundsDueBy(due, 10)).map((round) => [round.agentId, round.userId]),
                members: [
                  (yield* roundsOfMember(ada)).map((round) => round.agentId),
                  (yield* roundsOfMember(dean)).map((round) => round.agentId),
                ],
                changed: [
                  yield* roundChangedSince(ada, chief.id, new Date(0)),
                  yield* roundChangedSince(dean, chief.id, new Date(0)),
                ],
              },
              {
                wrote: [true, false, false, false],
                read: [Option.some(1), Option.none(), Option.none()],
                mode: Option.some(ROUNDS_MODE.DYNAMIC),
                due: [[chief.id, ada]],
                members: [[chief.id], []],
                changed: [true, false],
              },
            );
          }),
      );
    });
  },
);
