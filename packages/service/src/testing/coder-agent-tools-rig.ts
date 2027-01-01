import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  agentTaskId,
  archiveAgentCommitted,
  createAgent,
  fillAgentTitle,
  readAgent,
  readAgentOfConversation,
} from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { type ConversationTarget, storeWriter } from "@repo/database/models/writer";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  joinWorkspace,
  type openHostedStoreTestDatabase,
  openPrivateManager,
  openPrivateTask,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  type ManagerRole,
} from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { isWireArray, unparsedWire, valueFromJsonText, type WireBoundaryInput } from "@repo/wire";
import { Effect, Layer, Option, Predicate, Redacted } from "effect";
import { AgentBrowser } from "../agents/browser/agent-browser.js";
import type { AgentDoorSeams } from "../agents/coder-host/agent-doors.js";
import type { InboxSandboxDoor } from "../agents/coder-host/inbox-image.js";
import { NATIVE_SESSION_PREFIX } from "../agents/coder-host/native-runtime.js";
import { NativeAgentSessions } from "../agents/coder-host/runtime-sessions.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { SandboxDesktop } from "../agents/desktop/sandbox-desktop.js";
import type { AdmittedConversation } from "../agents/sessions/admitted-conversation.js";
import {
  type AgentSessions,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../agents/sessions/agent-sessions.js";
import { AgentSandbox } from "../agents/terminal/agent-sandbox.js";
import { callTool, type ServedTool } from "../agents/tool-catalog/catalog.js";
import {
  ACTION_RESULT_STATUS,
  isRecord,
  isWireString,
  RUN_EVENT,
  RUN_STATUS,
  RUN_TURN_ORIGIN,
  sessionKey,
  TURN_ORIGIN,
  TURN_TRIGGER,
  type WireRecord,
} from "../core.js";
import { DiscordServer, discordServerOver } from "../discord/discord-server.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import { LINK_OUTCOME } from "../github/github-installations.js";
import { PageLinks } from "../pages/page-links.js";
import {
  type ModelCatalog,
  modelCatalogOf,
  type OfferedModel,
} from "../providers/model-catalog.js";
import { SlackApp, slackAppService } from "../slack/slack-app.js";
import { SlackBot, slackBotOver } from "../slack/slack-bot.js";
import { LinearApp, linearAppService } from "../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { connectAgentApiKeys } from "./agent-credentials.js";
import { memoryBlobStore } from "./blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
} from "./github-app-fake.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "./integration-connect.js";
import { newestLineHeard } from "./line-heard.js";
import { LOCAL_AGENT_ENVIRONMENT } from "./local-agent.js";
import { openedOnBoot, scriptedHarness } from "./native-harness-fake.js";
import { posthogConfigured } from "./posthog-flags.js";

export const NOW = 1_800_000_000_000;

const RELAY = { owner: "Acme", name: "Relay" } as const;

export const RELAY_FULL_NAME = `${RELAY.owner}/${RELAY.name}`;

export const AGENT_CHOICE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  repository: RELAY_FULL_NAME,
} as const;

const AGENT_CHOICE_NAME = "Opus 5.5";

export const NOTE = "I renamed InviteToken to InvitationToken on main; rebase before you push.";

const CALLER_TITLE = "Invite expiry";

export const OPUS = "anthropic/claude-opus-5.5";

export const SOL = "openai/gpt-6.1-sol";

export const IN_THE_CLOUD = { machine: AGENT_MACHINE.VERCEL } as const;

export const MODE = { permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS } as const;

export const CHOSEN = { model: OPUS, effort: "low", ...MODE } as const;

const ANALYTICS = recordingProductAnalytics();

export const countedWith = (userId: string, name: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === name)
    .map((event) => event.properties);

export const CATALOG: readonly OfferedModel[] = [
  {
    id: OPUS,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
];

export const STACKED_BRANCH = "luke/invitation-expiry";

export const DEFAULT_BRANCH = "main";

const BRANCH_COMMIT = "89abcdef0123456789abcdef0123456789abcdef";

export const blobs = memoryBlobStore();

let minted = 0;

let installations = 0;

export function sessionId(): string {
  minted += 1;

  return `${NATIVE_SESSION_PREFIX.claude_code}${String(minted).padStart(22, "0")}`;
}

function admittedOf(agent: CallingAgent): AdmittedConversation {
  return {
    caller: agent.userId,
    target: { userId: agent.userId, conversationId: agent.conversationId },
    runtimeSessionId: agent.sessionId,
    timeZone: undefined,
  };
}

export type CallingAgent = Pick<StartedAgent, "userId" | "conversationId" | "sessionId">;

export interface StartedAgent extends ConversationTarget {
  readonly id: string;
  readonly name: string;
  readonly sessionId: string;
  readonly taskId: string;
}

const SESSIONS_PATH = "/sessions";

export interface SentCall {
  readonly path: string;
  readonly account: string;
  readonly body: string;
}

const SENTRY_CONFIGURED = Layer.succeed(
  SentryApp,
  sentryAppService(
    { slug: "luke", clientId: "sentry-client", clientSecret: Redacted.make("sentry-secret") },
    [],
  ),
);

const NO_SANDBOX: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

export const UNREACHED = Layer.mergeAll(
  blobs.layer,
  Layer.mock(AgentBrowser)({}),
  Layer.mock(AgentSandbox)({}),
  Layer.mock(SandboxDesktop)({}),
  Layer.succeed(PageLinks, { sandbox: undefined }),
  integrationConnectOf(() => CONNECTOR_ASKED_NOTHING),
  LOCAL_AGENT_ENVIRONMENT,
  Layer.succeed(SlackBot, slackBotOver(undefined)),
  Layer.succeed(SlackApp, slackAppService(undefined, [])),
  Layer.succeed(DiscordServer, discordServerOver(undefined)),
  Layer.succeed(LinearApp, linearAppService(undefined, [])),
);

function callAsAgent(
  host: AgentDoorSeams,
  agent: CallingAgent,
  tool: ServedTool,
  input: WireBoundaryInput,
  callId: string,
  sandbox: InboxSandboxDoor,
) {
  const context = { sandbox, callKey: Effect.succeed(callId), seams: host };

  return Effect.map(callTool(admittedOf(agent), tool, unparsedWire(input), context), (answer) => {
    const result = unparsedWire(answer.result);

    return isRecord(result) ? result : assert.fail(JSON.stringify(answer.result));
  });
}

export function sentWords(body: string | undefined): string {
  const parsed = valueFromJsonText(body ?? "");
  const message = isRecord(parsed) ? parsed.message : undefined;

  if (Predicate.isString(message)) return message;
  const [first] = isWireArray(message) ? message : [];

  return isRecord(first) && Predicate.isString(first.text) ? first.text : "";
}

export function listedIds(answer: WireRecord, key: string): readonly unknown[] {
  const listed = answer[key];
  assert.ok(isWireArray(listed), JSON.stringify(answer));

  return listed.map((each) => (isRecord(each) ? each.id : assert.fail(JSON.stringify(each))));
}

export async function openCoderAgentTools(
  database: Awaited<ReturnType<typeof openHostedStoreTestDatabase>>,
) {
  const writer = await database.run(storeWriter({ tools: CODER_TOOL_SET }));

  function hostOf(): AgentDoorSeams {
    return { writer: () => Effect.succeed(writer) };
  }

  async function agentOn(
    userId: string,
    taskId: string,
    automationRunId?: string,
  ): Promise<StartedAgent> {
    return claimed(userId, {
      ...AGENT_CHOICE,
      idempotencyKey: randomUUID(),
      taskId: taskId,
      descriptionSnapshot: "# Teammate invitations",
      prompt: null,
      automationRunId,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });
  }

  async function claimed(
    userId: string,
    start: Parameters<typeof createAgent>[1],
  ): Promise<StartedAgent> {
    const started = await database.run(
      createAgent(userId, {
        payer: AGENT_PAYER.API_KEY,
        ...start,
      }),
    );

    assert.ok(Option.isSome(started));
    const target = { userId, conversationId: started.value.agent.conversationId };
    const session = sessionId();
    assert.equal(await database.run(claimRuntimeSession(target, session, new Date(NOW))), true);

    return {
      ...target,
      id: started.value.agent.id,
      name: started.value.agent.title ?? AGENT_CHOICE_NAME,
      sessionId: session,
      taskId: agentTaskId(started.value.agent),
    };
  }

  async function fakeCoderSessions(workspaceId: string) {
    installations += 1;

    const installation: InstallationFixture = {
      id: 70 + installations,
      login: RELAY.owner,
      repositories: [RELAY],
    };

    assert.equal(
      await database.run(connectWorkspaceGitHub(workspaceId, installation)),
      LINK_OUTCOME.LINKED,
    );
    const sent: SentCall[] = [];

    const github = githubReaching([installation], undefined, undefined, (request) => {
      const { pathname } = new URL(request.url);
      const ref = decodeURIComponent(pathname.slice(`/repos/${RELAY_FULL_NAME}/git/ref/`.length));
      const branch = ref.slice("heads/".length);

      return pathname.startsWith(`/repos/${RELAY_FULL_NAME}/git/ref/heads%2F`) &&
        branch === DEFAULT_BRANCH
        ? Response.json({ object: { type: "commit", sha: BRANCH_COMMIT } })
        : undefined;
    });

    return { services: Layer.merge(harnessRecording(sent), github.layer), sent };
  }

  function harnessRecording(sent: SentCall[]): Layer.Layer<NativeAgentSessions> {
    const recorded = (
      path: string,
      account: string,
      body: Pick<SessionMessage, "message"> | { readonly turnId: string },
    ) => sent.push({ path, account, body: JSON.stringify(body) });

    const sessionsOf = (account: string): AgentSessions =>
      openedOnBoot({
        open: (message) =>
          Effect.promise(async () => {
            recorded(SESSIONS_PATH, account, { message: message.message });
            const session = sessionId();
            const target = { userId: account, conversationId: message.conversationId };
            await database.run(claimRuntimeSession(target, session, new Date(NOW)));

            return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: session } as const;
          }),
        send: (session, message) =>
          Effect.sync(() => {
            recorded(`${SESSIONS_PATH}/${session}`, account, { message: message.message });

            return {
              outcome: SESSION_SEND_OUTCOME.ACCEPTED,
              sessionId: session,
              deliveryId: "delivery-1",
            } as const;
          }),
        cancel: (session, turnId) =>
          Effect.sync(() => {
            recorded(`${SESSIONS_PATH}/${session}/cancel`, account, { turnId });

            return { outcome: SESSION_CANCEL_OUTCOME.ACCEPTED };
          }),
        reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
      });

    return Layer.succeed(NativeAgentSessions, scriptedHarness(sessionsOf));
  }

  async function peerCaller(
    host: AgentDoorSeams,
    agent: CallingAgent,
    services: Awaited<ReturnType<typeof fakeCoderSessions>>["services"],
    catalog: Layer.Layer<ModelCatalog> = modelCatalogOf(CATALOG),
  ) {
    return (
      tool: ServedTool,
      input: WireBoundaryInput,
      callId = "call-1",
      sandbox = NO_SANDBOX,
    ): Promise<WireRecord> =>
      database.run(
        callAsAgent(host, agent, tool, input, callId, sandbox).pipe(
          Effect.provide(
            Layer.mergeAll(
              services,
              catalog,
              ANALYTICS.layer,
              SENTRY_CONFIGURED,
              UNREACHED,
              memorySandbox().layer,
              posthogConfigured,
            ),
          ),
        ),
      );
  }

  const heardBy = (receiver: StartedAgent, body: string | undefined) =>
    database.run(newestLineHeard(receiver.userId, receiver.id, sentWords(body)));

  async function directMessage(
    host: AgentDoorSeams,
    from: StartedAgent,
    to: { readonly id: string },
    services: Awaited<ReturnType<typeof fakeCoderSessions>>["services"] | Layer.Layer<never>,
    callId = "call-1",
  ): Promise<WireRecord> {
    return database.run(
      callAsAgent(
        host,
        from,
        AGENT_TOOL.MESSAGE_AGENT,
        { agentId: to.id, text: NOTE },
        callId,
        NO_SANDBOX,
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            services,
            modelCatalogOf(CATALOG),
            ANALYTICS.layer,
            SENTRY_CONFIGURED,
            UNREACHED,
            memorySandbox().layer,
          ),
        ),
      ),
    );
  }

  async function turnOn(agent: StartedAgent, ended: boolean): Promise<string> {
    const target = { userId: agent.userId, conversationId: agent.conversationId };
    const turnId = randomUUID();
    const turn = { conversationId: sessionKey(target.conversationId), turnId };
    await database.run(
      Effect.gen(function* () {
        yield* writer.enqueueTurn(target, {
          turnId,
          origin: TURN_ORIGIN.TYPED,
          runtimeTurnId: "turn_0",
        });
        yield* writer.consume(target, {
          ...turn,
          kind: RUN_EVENT.TURN_STARTED,
          sequence: 1,
          origin: RUN_TURN_ORIGIN.TYPED,
          trigger: TURN_TRIGGER.ASK,
          at: NOW,
        });

        if (!ended) return;
        yield* writer.consume(target, {
          ...turn,
          kind: RUN_EVENT.TURN_ENDED,
          sequence: 2,
          status: RUN_STATUS.SUCCEEDED,
          responseIds: [],
          at: NOW,
        });
      }),
    );

    return turnId;
  }

  async function openWorkspaces() {
    const alice = await database.createUser();
    const bob = await database.createUser();
    const carol = await database.createUser();

    const invitations = await database.run(
      startTask(alice, { name: "Teammate invitations", repository: RELAY_FULL_NAME }),
    );

    const workspaceId = invitations.workspaceId;
    await database.run(connectAgentApiKeys(alice));
    await database.run(joinWorkspace(workspaceId, bob));
    await database.run(connectAgentApiKeys(bob));

    const billing = await database.run(
      createTask(bob, {
        organizationId: workspaceId,
        name: "Billing",
        repository: RELAY_FULL_NAME,
      }),
    );

    const caller = { ...(await agentOn(alice, invitations.id)), name: CALLER_TITLE };
    assert.equal(await database.run(fillAgentTitle(alice, caller.id, CALLER_TITLE)), true);
    const teammates = await agentOn(bob, billing.id);
    const archived = await agentOn(alice, invitations.id);
    await database.run(
      Effect.flatMap(memberDb(alice), (db) => archiveAgentCommitted(db, archived.id, true)),
    );

    const elsewhere = await database.run(openWorkspace(carol));
    await database.run(connectAgentApiKeys(carol));
    await database.run(joinWorkspace(elsewhere, alice));

    const elsewhereTask = await database.run(
      createTask(carol, {
        organizationId: elsewhere,
        name: "Elsewhere",
        repository: RELAY_FULL_NAME,
      }),
    );

    const otherWorkspaces = await agentOn(carol, elsewhereTask.id);

    const stranger = await database.createUser();

    const strangersTask = await database.run(
      startTask(stranger, { name: "Stranger's plan", repository: RELAY_FULL_NAME }),
    );

    await database.run(connectAgentApiKeys(stranger));

    const strangers = await agentOn(stranger, strangersTask.id);

    return {
      workspaceId,
      elsewhere,
      plans: { invitations: invitations.id, billing: billing.id, elsewhere: elsewhereTask.id },
      numbers: { invitations: 1, billing: 2 },
      agents: { caller, teammates, archived, otherWorkspaces, strangers },
    };
  }

  async function managerOn(
    userId: string,
    workspaceId: string,
    managerRole?: ManagerRole,
  ): Promise<CallingAgent> {
    const started = await database.run(
      createAgent(userId, {
        ...AGENT_CHOICE,
        payer: AGENT_PAYER.API_KEY,
        idempotencyKey: randomUUID(),
        taskId: null,
        workspaceId,
        descriptionSnapshot: null,
        prompt: null,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        kind: AGENT_KIND.MANAGER,
        managerRole,
      }),
    );

    assert.ok(Option.isSome(started));
    const target = { userId, conversationId: started.value.agent.conversationId };
    const session = sessionId();
    assert.equal(await database.run(claimRuntimeSession(target, session, new Date(NOW))), true);

    return { ...target, sessionId: session };
  }

  async function storedStart(userId: string, started: WireRecord) {
    assert.equal(started.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(started));
    assert.ok(isRecord(started.agent) && isWireString(started.agent.id));

    return Option.getOrThrow(await database.run(readAgent(userId, started.agent.id)));
  }

  async function openSides() {
    const { workspaceId, plans: tasks, agents } = await openWorkspaces();
    const agentSessions = await fakeCoderSessions(workspaceId);
    const alice = agents.caller.userId;
    const manager = await database.run(openPrivateManager(alice, workspaceId));
    const raise = await database.run(openPrivateTask(alice, workspaceId, manager.id, "Raise"));
    const inside = await agentOn(alice, raise.id);
    const caller = (agent: CallingAgent) => peerCaller(hostOf(), agent, agentSessions.services);

    return { workspaceId, tasks, agents, agentSessions, alice, manager, raise, inside, caller };
  }

  const idOfAgent = async ({ userId, conversationId }: CallingAgent) =>
    Option.getOrThrow(await database.run(readAgentOfConversation(userId, conversationId))).id;

  return {
    writer,
    hostOf,
    agentOn,
    claimed,
    fakeCoderSessions,
    peerCaller,
    heardBy,
    directMessage,
    turnOn,
    openWorkspaces,
    managerOn,
    storedStart,
    openSides,
    idOfAgent,
  };
}
