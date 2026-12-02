import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_MACHINE, AGENT_PAYER } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Exit, Option, Result } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { agentPin } from "../../schemas/agent-pin.js";
import { member, organization, user } from "../../schemas/auth.js";
import { conversations } from "../../schemas/storage.js";
import { CONVERSATION_KIND, CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import {
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openChiefOfStaff,
} from "../../testing/index.js";
import {
  type Agent,
  archiveAgent,
  createAgent,
  deleteAgent,
  listPublishedAgentsById,
  listVisibleAgentsByIdPrefix,
  listWorkspaceAgents,
  type NewAgent,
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
import { registerDevice } from "../device-store.js";
import { createTask } from "../task-store.js";

/**
 * The workers a coding agent's conversation delegated to, over a real
 * dialect: every delegation its conversation recorded by a kept call, oldest
 * first, each on the pair it recorded, and none of another account's. And
 * a turn Anthropic refused Fast for, as its usage reads it. And the
 * workspace's agents listed for its members alone. And what sent
 * each of the developer's lines to an agent, read by the agent's account.
 * And where in a turn under way each line arrived, as the turn took it in.
 * And the turn each ask the voice handed on ran in, as its binding names it.
 * And who an agent writes as on GitHub, settled once by its first session.
 * And an agent's pin, which is its reader's own, as a plan's is.
 * And an agent with no repository, started blank, which a call names.
 * And how an agent is run: its runtime, its harness's session, its
 * runner's bearer digest, and who pays for it.
 * And the agent a conversation is, one at most, read by its header.
 * And an agent deleted for good by any member of its workspace, once it stands stopped.
 * And the description notes a native agent's running turn holds reserved, its account's alone.
 * And the account's own agent that started an agent, which no other account's agent stands for.
 *
 * Synthetic accounts and conversations throughout.
 */

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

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
    yield* db
      .insert(member)
      .values({ id: randomUUID(), organizationId: id, userId, role: "owner", createdAt: now });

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

it.layer(getTestDB())("the coding-agent store's agents read by id", (it) => {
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
          read.map(({ agent, published }) => [agent.id, agent.archivedAt !== null, published]),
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

it.layer(getTestDB())("the coding-agent store's agents of a workspace", (it) => {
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
        const at = (hour: number) => new Date(`2026-10-14T${String(hour).padStart(2, "0")}:00:00Z`);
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
        const ids = (agents: readonly { readonly id: string }[]) => agents.map((agent) => agent.id);

        assert.deepEqual(ids(yield* listWorkspaceAgents(teammate, workspace, { limit: 10 })), [
          newest.agentId,
          web.agentId,
          oldest.agentId,
        ]);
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

        const oldTask = yield* createTask(starter, { organizationId: workspace, name: "Old" });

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

        assert.equal(names.size, 2, "a plan of a workspace the account is not in names nothing");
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

it.layer(getTestDB())("the coding-agent store's kept pull request", (it) => {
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

it.layer(getTestDB())("the coding-agent store's routing of an agent", (it) => {
  const startIn = (
    starter: string,
    organizationId: string,
    routing: Pick<NewAgent, "runtime" | "payer"> = { runtime: CONVERSATION_RUNTIME.RETIRED },
  ) =>
    Effect.gen(function* () {
      const { id: taskId } = yield* createTask(starter, { organizationId, name: "Flaky tests" });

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
    "a runner's bearer digest finds the agent's conversation under its starter until it is retired, and another digest finds none",
    () =>
      Effect.gen(function* () {
        const starter = yield* openAccount;
        const workspace = yield* openWorkspace(starter);

        const agent = yield* startIn(starter, workspace, {
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
        });

        yield* recordAgentRunnerToken(starter, agent.id, "digest-held");

        const held = yield* readRunnerTokenConversation("digest-held");
        const other = yield* readRunnerTokenConversation("digest-other");
        yield* recordAgentRunnerToken(starter, agent.id, null);
        const retired = yield* readRunnerTokenConversation("digest-held");

        assert.deepEqual(Option.getOrThrow(held), {
          userId: starter,
          conversationId: agent.conversationId,
          runtimeSessionId: null,
          launch: 1,
        });
        assert.ok(Option.isNone(other));
        assert.ok(Option.isNone(retired));
      }),
  );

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

it.layer(getTestDB())("the coding-agent store's agent of a conversation", (it) => {
  const startIn = (starter: string, organizationId: string) =>
    Effect.gen(function* () {
      const { id: taskId } = yield* createTask(starter, { organizationId, name: "Flaky tests" });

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

  it.effect("a second agent on a conversation an agent already has is refused", () =>
    Effect.gen(function* () {
      const starter = yield* openAccount;
      const workspace = yield* openWorkspace(starter);
      const agent = yield* startIn(starter, workspace);
      const db = yield* Database;

      const second = yield* Effect.exit(
        db.insert(agentTable).values({
          organizationId: workspace,
          userId: starter,
          taskId: agent.taskId,
          conversationId: agent.conversationId,
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          idempotencyKey: randomUUID(),
        }),
      );

      assert.ok(Exit.isFailure(second));
      assert.deepEqual(
        Option.map(
          yield* readAgentOfConversation(starter, agent.conversationId),
          (read) => read.id,
        ),
        Option.some(agent.id),
      );
    }),
  );
});

it.layer(getTestDB())("the coding-agent store's delete of an agent", (it) => {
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
          beforeDelete: (ids: readonly string[]) => Effect.sync(() => void retired.push([...ids])),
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

it.layer(getTestDB())("the coding-agent store's search of a workspace's agents", (it) => {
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
