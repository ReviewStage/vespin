import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { PRIMARY_BASE_BRANCH, PRIMARY_REPOSITORY } from "@repo/database/models/primary-repository";
import { listTasks } from "@repo/database/models/task-store";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import { fakeWorkspaceSeams, getTestDB, openWorkspace } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { TASK_PRIORITY, TASK_STATUS, type TaskCreateRequest } from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import { type Context, Effect, Layer, Option } from "effect";
import { OnboardingEvents } from "../accounts/onboarding-events.js";
import {
  AGENT_CALLER,
  type AgentCall,
  runStartAgent,
  START_AGENT_REFUSAL,
} from "../agents/agent-tools.js";
import { NativeAgentSessions, routedSessions } from "../agents/coder-host/runtime-sessions.js";
import type { StartServices } from "../agents/coder-host/start.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { sessionSandboxesLayer } from "../agents/session-sandboxes.js";
import {
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../agents/sessions/agent-sessions.js";
import { runCreateTask } from "../agents/task-tools.js";
import { ACTION_RESULT_STATUS } from "../core.js";
import { recordingProductAnalytics, SERVER_TASK_SOURCE } from "../events/server-events.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import type { WebServices } from "../runtime.js";
import { tasksProcedures } from "../tasks/tasks-procedures.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { scriptedHarness } from "../testing/native-harness-fake.js";
import { keepAwakeDetached } from "../testing/session-sandboxes-fake.js";

const RELAY = { owner: "Acme", name: "Relay" } as const;
const REACHED = `${RELAY.owner}/${RELAY.name}`;
const UNREACHED = "Elsewhere/Vault";
const BRANCH = "main";

const INSTALLATIONS: readonly InstallationFixture[] = [1, 2].map((id) => ({
  id,
  login: RELAY.owner,
  accountId: 90_000 + id,
  repositories: [RELAY],
}));

const WORK = {
  name: "Invite expiry",
  brief: "Invitations never expire.",
  prompt: "Expire an invitation after a week.",
  model: AGENT_DEFAULT_CHOICE.model,
  effort: "high",
} as const;

const opened = (installation: InstallationFixture) =>
  Effect.gen(function* () {
    const owner = yield* openGithubUser();
    const workspaceId = yield* openWorkspace(owner);
    yield* connectAgentApiKeys(owner);
    yield* connectWorkspaceGitHub(workspaceId, installation);
    const analytics = recordingProductAnalytics();
    const activity: { readonly days: number; readonly lastDay: number }[] = [];
    const booted: string[] = [];

    const harness = scriptedHarness(() => ({
      open: (message) =>
        Effect.sync(() => {
          booted.push(JSON.stringify(message.message));

          return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: randomUUID() };
        }),
      send: (sessionId) =>
        Effect.succeed({
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          deliveryId: randomUUID(),
        }),
      cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
      reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
    }));

    const github = githubReaching(INSTALLATIONS, undefined, undefined, (sent) =>
      new URL(sent.url).pathname.startsWith(`/repos/${REACHED}/git/ref/`)
        ? Response.json({ object: { type: "commit", sha: "c".repeat(40) } })
        : undefined,
    );

    const services = yield* Effect.context<StartServices>().pipe(
      Effect.provide(
        Layer.mergeAll(
          github.layer,
          modelCatalogOf([
            {
              id: AGENT_DEFAULT_CHOICE.model,
              name: "Claude Opus 5.5",
              provider: MODEL_PROVIDER.ANTHROPIC,
              efforts: ["low", "medium", "high", "max"],
            },
          ]),
          analytics.layer,
          memorySandbox().layer,
          LOCAL_AGENT_ENVIRONMENT,
          Layer.succeed(NativeAgentSessions, harness),
          Layer.succeed(OnboardingEvents, {
            signedUp: () => Effect.void,
            inviteAccepted: () => Effect.void,
            taskActivity: (_email, reported) => Effect.sync(() => void activity.push(reported)),
            forget: () => Effect.void,
          }),
        ),
      ),
    );

    return { owner, workspaceId, analytics, activity, booted, services };
  });

type Opened = Effect.Success<ReturnType<typeof opened>>;

const throughProcedure = ({ owner, workspaceId, services }: Opened, repository: string) =>
  Effect.gen(function* () {
    const handle = hostedFetchAsClient({
      tasks: tasksProcedures({
        resolveUserId: () => Effect.succeed(Option.some(owner)),
        sessionSandboxes: sessionSandboxesLayer,
        keepAwake: keepAwakeDetached,
        workspaces: yield* fakeWorkspaceSeams,
      }),
    });

    const body: TaskCreateRequest = {
      workspaceId,
      name: WORK.name,
      brief: WORK.brief,
      status: TASK_STATUS.IN_PROGRESS,
      priority: TASK_PRIORITY.HIGH,
      assigneeId: owner,
      repository,
      agent: {
        idempotencyKey: randomUUID(),
        prompt: WORK.prompt,
        model: WORK.model,
        effort: WORK.effort,
        permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
        runsOn: { machine: AGENT_MACHINE.VERCEL },
        branch: BRANCH,
      },
    };

    return yield* Effect.promise(async () => {
      const response = await handle(
        new Request("https://app.test/api/tasks", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
        // SAFETY: a start yields only the services this rig provides; another one dies and fails the test.
        services as Context.Context<WebServices>,
      );

      return JSON.parse(await response.text());
    });
  });

const throughTools = ({ owner, workspaceId, services }: Opened, repository: string) =>
  Effect.gen(function* () {
    const sessions = yield* routedSessions(owner);
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

    const call = (): AgentCall => ({
      caller: { kind: AGENT_CALLER.MEMBER, userId: owner, workspaceId, clientId: "client" },
      agentSessions: sessions,
      agentSessionsAs: () => sessions,
      writer: Effect.succeed(writer),
      clientKey: randomUUID(),
    });

    const wire = (input: WireBoundaryInput) => unparsedWire(input);

    const made = yield* runCreateTask(
      call(),
      wire({
        name: WORK.name,
        brief: WORK.brief,
        status: TASK_STATUS.IN_PROGRESS,
        priority: TASK_PRIORITY.HIGH,
        assignee: `${LINK_ORIGIN}/acme/person/${owner}`,
      }),
    );

    assert.equal(made.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(made));
    const [row] = yield* tasksOf(owner);
    assert.ok(row);

    return yield* runStartAgent(
      call(),
      wire({
        taskId: row.id,
        prompt: WORK.prompt,
        model: WORK.model,
        effort: WORK.effort,
        permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
        runsOn: { machine: AGENT_MACHINE.VERCEL },
        repository,
        branch: BRANCH,
      }),
    );
  }).pipe(Effect.provideContext(services));

const tasksOf = (userId: string) => Effect.flatMap(memberDb(userId), (db) => listTasks(db));

const agentsOf = (userId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({
        prompt: agentTable.prompt,
        model: agentTable.model,
        effort: agentTable.effort,
        contextWindow: agentTable.contextWindow,
        machine: agentTable.machine,
        permissionMode: agentTable.permissionMode,
        payer: agentTable.payer,
        kind: agentTable.kind,
        repository: PRIMARY_REPOSITORY,
        startBranch: PRIMARY_BASE_BRANCH,
      })
      .from(agentTable)
      .where(eq(agentTable.userId, userId)),
  );

const workOf = ({ owner, analytics, activity, booted }: Opened) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const tasks = yield* db
      .select({
        name: task.name,
        brief: task.brief,
        status: task.status,
        priority: task.priority,
        assigneeId: task.assigneeId,
      })
      .from(task)
      .where(eq(task.userId, owner));

    return {
      tasks: tasks.map(({ assigneeId, ...row }) => ({ ...row, isAssigned: assigneeId === owner })),
      agents: yield* agentsOf(owner),
      events: analytics.recorded.map(({ name, properties }) => ({ name, properties })),
      activity,
      booted: booted.length,
    };
  });

it.layer(getTestDB())("work a member starts", (it) => {
  it.effect(
    "the same request through the procedure and through create_task and start_agent makes the same task and agent and reports the same activity, save the source each names",
    () =>
      Effect.gen(function* () {
        const [first, second] = INSTALLATIONS;
        assert.ok(first && second);
        const panel = yield* opened(first);
        const tools = yield* opened(second);

        const answered = yield* throughProcedure(panel, REACHED);
        assert.equal(answered.agentRefusal, undefined, JSON.stringify(answered));
        const started = yield* throughTools(tools, REACHED);
        assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));

        const byPanel = yield* workOf(panel);
        const byTools = yield* workOf(tools);

        assert.deepEqual(
          [byPanel.tasks.length, byPanel.agents.length, byPanel.booted, byPanel.activity.length],
          [1, 1, 1, 1],
        );
        assert.deepEqual(
          [byPanel, byTools].map(({ events }) => events[0]?.properties),
          [{ source: SERVER_TASK_SOURCE.SIDEBAR }, { source: SERVER_TASK_SOURCE.AGENT }],
        );
        assert.deepEqual(
          { ...byTools, events: byTools.events.slice(1) },
          { ...byPanel, events: byPanel.events.slice(1) },
        );
      }),
  );

  it.effect(
    "neither path starts an agent in a repository its viewer cannot reach, and the task each made stays",
    () =>
      Effect.gen(function* () {
        const [first, second] = INSTALLATIONS;
        assert.ok(first && second);
        const panel = yield* opened(first);
        const tools = yield* opened(second);

        const answered = yield* throughProcedure(panel, UNREACHED);
        assert.equal(answered.agentRefusal?.error, HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE);
        assert.deepEqual(yield* throughTools(tools, UNREACHED), {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: START_AGENT_REFUSAL.NOT_REACHABLE,
        });

        for (const work of [yield* workOf(panel), yield* workOf(tools)]) {
          assert.deepEqual([work.tasks.length, work.agents.length, work.booted], [1, 0, 0]);
        }
      }),
  );
});
