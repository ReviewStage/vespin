import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeMemberPreferences } from "@repo/database/models/account-store";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import {
  type Agent,
  readAgent,
  readAgentRouting,
  readVisibleAgent,
} from "@repo/database/models/agent-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { registerDevice, saveCommandDeviceSettings } from "@repo/database/models/device-store";
import { listManagerMembers } from "@repo/database/models/manager-member-store";
import { parseKeyRing, sealProviderKey } from "@repo/database/models/provider-key-seal";
import {
  removeProviderKey,
  saveProviderKey,
  setPlanStatus,
} from "@repo/database/models/provider-key-store";
import {
  claimRuntimeSession,
  recordedRuntimeSession,
} from "@repo/database/models/recorded-session";
import { setAppRepositoriesChecked } from "@repo/database/models/workspace-repositories";
import { addWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { device } from "@repo/database/schemas/device";
import { chatColumns, inboxMessage } from "@repo/database/schemas/inbox-message";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MANAGER_MEMBER_ROLE } from "@repo/database/storage-vocabulary";
import {
  createTask,
  DEVICE_LAYOUT,
  getTestDB,
  joinWorkspace,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  LOCAL_AGENT_REFUSAL,
  MESSAGE_SENDER,
} from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import {
  DEVICE_CAPABILITY,
  DEVICE_VMS_UNAVAILABLE,
  type DeviceCapability,
} from "@repo/features/device-agent-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MANAGER_TEMPLATE_DRAFT } from "@repo/features/manager-templates";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import type { ManagerCreateRequest } from "@repo/wire/agents";
import { temporaryDirectory } from "@repo/wire/testing";
import { FOLDER_FALLBACK_PART } from "@repo/wire/ui-messages";
import { and, asc, eq, sql } from "drizzle-orm";
import { Duration, Effect, Layer, Option, Redacted, Result } from "effect";
import { USER_ROLE } from "../../admin/admin-access.js";
import { MESSAGE_CHANNEL } from "../../core.js";
import { HostedEnvironment } from "../../environment.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_HOST_VMS_UNREPORTED,
} from "../../events/server-events.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  localAgentRefused,
  repositoryNotReachable,
} from "../../http/http-effect.js";
import { modelCatalogOf } from "../../providers/model-catalog.js";
import { AGENT_KEY_RING, connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { agentUserAsk } from "../../testing/agent-user-command.js";
import {
  connectWorkspaceGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_MEMBER,
  githubReaching,
  type InstallationFixture,
  memberRepositoryJson,
  openGithubUser,
  openTokenMember,
  repositoryIdOf,
} from "../../testing/github-app-fake.js";
import { noHostedEnvironment } from "../../testing/hosted-environment.js";
import { ranInWorkspace, workspaceCheckout } from "../../testing/source-sandbox.js";
import { putAwaySandbox } from "../agent-sandbox-open.js";
import { startRefusalWords } from "../agent-tools.js";
import {
  type AgentSessions,
  MACHINE_UP,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../sessions/agent-sessions.js";
import { DeviceWithoutVms, HOST_VM_FALLBACK } from "./device-vm-fallback.js";
import { introduceMadeManager } from "./manager-intro.js";
import { startManager } from "./manager-start.js";
import { acceptedAgentChoice, requestedAsk, type StartAsk, startAgent } from "./start.js";

const COPIED = { commit: "c".repeat(40), head: "a".repeat(40) } as const;

let workspaceRoot: string | undefined;

const sandboxes = memorySandbox({
  run: (ran) => {
    if (agentUserAsk(ran.ask)?.command !== "sh") return undefined;

    return workspaceRoot === undefined
      ? { exitCode: 0, stdout: `${COPIED.commit} ${COPIED.head}\n`, stderr: "" }
      : ranInWorkspace(workspaceRoot, ran.ask);
  },
});

const SUITE = Layer.merge(getTestDB(), sandboxes.layer);

const RELAY = { owner: "Acme", name: "Relay" } as const;
const RELAY_REPOSITORY = `${RELAY.owner}/${RELAY.name}`;

const INSTALLATIONS: readonly InstallationFixture[] = Array.from({ length: 24 }, (_, index) => ({
  id: 8_000 + index,
  login: RELAY.owner,
  accountId: 80_000 + index,
  repositories: [RELAY],
}));

let installationsConnected = 0;

const TASK = "Find the flakiest test in CI this week and fix it.";

function fakeAgentSessions() {
  const opened: SessionMessage[] = [];

  const sessions: AgentSessions = {
    boot: () =>
      Effect.succeed({
        outcome: SESSION_SEND_OUTCOME.ACCEPTED,
        sessionId: `wrun_${randomUUID()}`,
        up: Effect.succeed(MACHINE_UP.READY),
      }),
    open: (message) =>
      Effect.sync(() => {
        opened.push(message);

        return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: `wrun_${randomUUID()}` };
      }),
    send: (sessionId, message) =>
      Effect.sync(() => {
        opened.push(message);

        return { outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId, deliveryId: randomUUID() };
      }),
    cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
    reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
  };

  const agentSessions = Effect.succeed(sessions);

  return { opened, sessions, agentSessions };
}

const API_KEY_ONLY_MODEL = "anthropic/claude-sonnet-5.5";

const catalog = modelCatalogOf([
  {
    id: AGENT_DEFAULT_CHOICE.model,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
  {
    id: API_KEY_ONLY_MODEL,
    name: "Claude Sonnet 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high"],
    credentials: [PROVIDER_KEY_KIND.API_KEY],
  },
]);

const services = Layer.mergeAll(githubReaching(INSTALLATIONS).layer, catalog);

const GEMINI = { model: "google/gemini-4-neon", name: "Gemini 4 Neon" } as const;

const withGemini = Layer.mergeAll(
  githubReaching(INSTALLATIONS).layer,
  modelCatalogOf([
    {
      id: AGENT_DEFAULT_CHOICE.model,
      name: "Claude Opus 5.5",
      provider: MODEL_PROVIDER.ANTHROPIC,
      efforts: ["low", "medium", "high", "max"],
    },
    {
      id: GEMINI.model,
      name: GEMINI.name,
      provider: MODEL_PROVIDER.GOOGLE,
      efforts: ["low", "medium", "high"],
    },
  ]),
);

const ULTRAFAST = "openai/gpt-6.2-astra-ultrafast";

const withUltrafast = Layer.mergeAll(
  githubReaching(INSTALLATIONS).layer,
  modelCatalogOf([
    {
      id: AGENT_DEFAULT_CHOICE.model,
      name: "Claude Opus 5.5",
      provider: MODEL_PROVIDER.ANTHROPIC,
      efforts: ["low", "medium", "high", "max"],
    },
    {
      id: ULTRAFAST,
      name: "GPT-6.2 Astra Ultrafast",
      provider: MODEL_PROVIDER.OPENAI,
      efforts: ["low", "medium", "high"],
      credentials: [PROVIDER_KEY_KIND.API_KEY],
    },
  ]),
);

const openConnectedWorkspace = Effect.gen(function* () {
  const owner = yield* openGithubUser();
  const workspaceId = yield* openWorkspace(owner);
  yield* connectAgentApiKeys(owner);
  const installation = INSTALLATIONS[installationsConnected++];
  assert.ok(installation);
  yield* connectWorkspaceGitHub(workspaceId, installation);

  return { owner, workspaceId, installation };
});

const promptAsk = (
  owner: string,
  workspaceId: string,
  repository: string | null = RELAY_REPOSITORY,
) =>
  Effect.map(
    createTask(owner, { organizationId: workspaceId, repository }),
    (made): StartAsk => ({
      taskId: made.id,
      prompt: TASK,
      idempotencyKey: randomUUID(),
      choice: undefined,
    }),
  );

const sandboxPutAway = (owner: string, source: Agent) =>
  Effect.gen(function* () {
    const target = { userId: owner, conversationId: source.conversationId };
    const recorded = yield* recordedRuntimeSession(target);
    const sessionId = recorded ?? `wrun_${randomUUID()}`;

    assert.ok(yield* claimRuntimeSession(target, sessionId, new Date()));
    const name = `agent-sandbox-${sessionId}`;
    yield* adoptedSessionSandbox(
      { sessionId, agentId: source.id, recordedAt: new Date(0) },
      { provider: SANDBOX_PROVIDER.VERCEL, namespace: "", instanceId: name },
    );
    const standing = sandboxes.stand({ name });
    yield* putAwaySandbox(sandboxes.service, {
      name,
      running: standing.running,
      session: sessionId,
    }).pipe(Effect.provide(services));
  });

it.layer(SUITE)("an agent started on a prompt", (it) => {
  it.effect(
    "a Start on no task opens one agent in the workspace on the repository it names, handed the prompt, a retry under its key opens nothing again, and an account outside the workspace starts nothing",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const outsider = yield* openGithubUser();
        yield* openWorkspace(outsider);
        yield* connectAgentApiKeys(outsider);
        const { opened, agentSessions } = fakeAgentSessions();

        const ask: StartAsk = {
          taskId: null,
          workspaceId,
          repository: RELAY_REPOSITORY,
          prompt: TASK,
          idempotencyKey: randomUUID(),
          choice: undefined,
        };

        const first = yield* startAgent(agentSessions, owner, ask).pipe(Effect.provide(services));
        const again = yield* startAgent(agentSessions, owner, ask).pipe(Effect.provide(services));

        const refused = yield* Effect.result(
          startAgent(agentSessions, outsider, { ...ask, idempotencyKey: randomUUID() }).pipe(
            Effect.provide(services),
          ),
        );

        const agent = Option.getOrThrow(yield* readAgent(owner, first.agent.id));
        assert.deepEqual(
          [agent.taskId, agent.organizationId, agent.repository, agent.prompt],
          [null, workspaceId, RELAY_REPOSITORY, TASK],
        );
        assert.deepEqual([again.created, again.agent.id], [false, first.agent.id]);
        assert.ok(Result.isFailure(refused));
        assert.equal(refused.failure, HOSTED_REFUSAL.NOT_FOUND);
        assert.deepEqual(
          opened.map((message) => message.conversationId),
          [agent.conversationId],
        );
      }),
  );

  it.effect(
    "a Start under an id its starter chose answers the starter's retry under a new key with that agent, opening nothing again, and refuses a Manager made under the same id as taken",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const { opened, agentSessions } = fakeAgentSessions();
        const id = randomUUID();

        const ask: StartAsk = {
          id,
          taskId: null,
          workspaceId,
          repository: RELAY_REPOSITORY,
          prompt: TASK,
          idempotencyKey: randomUUID(),
          choice: undefined,
        };

        const first = yield* startAgent(agentSessions, owner, ask).pipe(Effect.provide(services));

        const again = yield* startAgent(agentSessions, owner, {
          ...ask,
          idempotencyKey: randomUUID(),
        }).pipe(Effect.provide(services));

        const manager = yield* Effect.result(
          startManager(agentSessions, owner, {
            id,
            idempotencyKey: randomUUID(),
            workspaceId,
            name: "Billing",
            runsOn: { machine: AGENT_MACHINE.VERCEL },
            model: AGENT_DEFAULT_CHOICE.model,
            effort: "high",
          }).pipe(Effect.provide(services)),
        );

        assert.deepEqual(
          [first.agent.id, first.created, again.agent.id, again.created, opened.length],
          [id, true, id, false, 1],
        );
        assert.ok(Result.isFailure(manager));
        assert.equal(manager.failure, HOSTED_REFUSAL.ID_TAKEN);
      }),
  );

  it.effect(
    "a Manager made private is read by its creator and the members named with it, never by another in the workspace, and naming someone outside the workspace makes none",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const named = yield* openGithubUser();
        const other = yield* openGithubUser();
        const outsider = yield* openGithubUser();
        yield* joinWorkspace(workspaceId, named);
        yield* joinWorkspace(workspaceId, other);
        const { agentSessions } = fakeAgentSessions();

        const made = (privateTo: readonly string[]) =>
          Effect.result(
            startManager(agentSessions, owner, {
              idempotencyKey: randomUUID(),
              workspaceId,
              name: "Fundraise",
              runsOn: { machine: AGENT_MACHINE.VERCEL },
              model: AGENT_DEFAULT_CHOICE.model,
              effort: "high",
              privateTo,
            }).pipe(Effect.provide(services)),
          );

        const refused = yield* made([outsider]);
        const { agent } = Result.getOrThrow(yield* made([named]));

        const members = yield* listManagerMembers(agent.id);

        expect(Result.isFailure(refused) && refused.failure).toEqual(HOSTED_REFUSAL.NOT_FOUND);
        expect(members.map(({ userId, role }) => [userId, role]).sort()).toEqual(
          [
            [owner, MANAGER_MEMBER_ROLE.OWNER],
            [named, MANAGER_MEMBER_ROLE.MEMBER],
          ].sort(),
        );
        expect(Option.isSome(yield* readVisibleAgent(named, agent.id))).toBe(true);
        expect(Option.isNone(yield* readVisibleAgent(other, agent.id))).toBe(true);
      }),
  );

  it.effect(
    "a Manager is made on no task as its creator's, named as asked, wearing the face picked, keeping the instructions written, in no repository whatever an older client's request names, its first turn opened on the script for those instructions, which its chat never shows, and an account outside the workspace makes none",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const outsider = yield* openGithubUser();
        yield* openWorkspace(outsider);
        yield* connectAgentApiKeys(outsider);
        const { opened, agentSessions } = fakeAgentSessions();

        const request: ManagerCreateRequest = {
          idempotencyKey: randomUUID(),
          workspaceId,
          name: "Billing",
          personalName: " Ada ",
          repositories: [RELAY_REPOSITORY],
          runsOn: { machine: AGENT_MACHINE.VERCEL },
          model: AGENT_DEFAULT_CHOICE.model,
          effort: "high",
          face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PEACH },
          instructions: "Triage billing bugs first.",
        };

        const made = (userId: string) =>
          Effect.result(
            startManager(agentSessions, userId, request).pipe(Effect.provide(services)),
          );

        const outside = yield* made(outsider);
        const started = yield* made(owner);

        assert.ok(Result.isFailure(outside));
        assert.equal(outside.failure, HOSTED_REFUSAL.NOT_FOUND);
        assert.ok(Result.isSuccess(started));
        const agent = Option.getOrThrow(yield* readAgent(owner, started.success.agent.id));
        assert.deepEqual(
          [
            agent.kind,
            agent.taskId,
            agent.organizationId,
            agent.userId,
            agent.title,
            agent.personalName,
            agent.prompt,
            agent.face,
            agent.repository,
            agent.instructions,
          ],
          [
            AGENT_KIND.MANAGER,
            null,
            workspaceId,
            owner,
            "Billing",
            "Ada",
            null,
            { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PEACH },
            null,
            "Triage billing bugs first.",
          ],
        );

        const db = yield* Database;

        const lines = yield* db
          .select({ metadata: messages.metadata })
          .from(messages)
          .where(eq(messages.conversationId, agent.conversationId));

        const chat = yield* db
          .select({ id: chatColumns.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.agentId, agent.id));

        assert.deepEqual(
          [
            lines.map(({ metadata }) =>
              metadata !== null && "channel" in metadata ? metadata.channel : undefined,
            ),
            chat,
          ],
          [[MESSAGE_CHANNEL.APP], []],
          "its introduction is one line, the app's, which its chat holds no message of",
        );
        assert.equal(
          String(opened.find((each) => each.conversationId === agent.conversationId)?.message),
          [
            "Send exactly these as separate messages in your chat, filling in the braces:",
            "Hi, I'm Billing.",
            "I'll be in charge of {one line on what your instructions have you own}.",
            'Call `chat_send` once per line, in this order, each with `thread` "new", `intent` `quiet`, and no ask.',
          ].join("\n"),
          "a new Manager says hi and the charge its instructions give it, asking the member nothing",
        );

        const templated = yield* startManager(agentSessions, owner, {
          ...request,
          idempotencyKey: randomUUID(),
          name: MANAGER_TEMPLATE_DRAFT.backend.name,
          personalName: "  ",
          instructions: MANAGER_TEMPLATE_DRAFT.backend.instructions,
        }).pipe(Effect.provide(services));

        const templatedAgent = Option.getOrThrow(yield* readAgent(owner, templated.agent.id));
        assert.deepEqual(
          [started.success.agent.personalName, templated.agent.personalName],
          ["Ada", undefined],
        );
        assert.equal(templatedAgent.personalName, null);
        assert.equal(templatedAgent.managerTemplate, "backend");
        assert.equal(templatedAgent.instructions, null);
        assert.ok(
          String(
            opened.find((each) => each.conversationId === templatedAgent.conversationId)?.message,
          ).includes("I'll be in charge of {one line on what your instructions have you own}."),
          "an untouched template Manager stores its template key and still introduces its charge",
        );
      }),
  );

  it.effect(
    "a Manager whose owner's only credential is a plan at its limit is sent no introduction, and is sent it once a key connects",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        const ring = parseKeyRing(AGENT_KEY_RING);
        assert.ok(Result.isSuccess(ring));

        const planOwner = {
          userId: owner,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        };

        const planId = yield* saveProviderKey({
          ...planOwner,
          workspaceId,
          sealed: sealProviderKey(ring.success, planOwner, Redacted.make("sk-ant-oat01-fixture")),
          hint: "sk-ant-oat01-…",
          fastAccess: null,
          now: new Date(0),
        });

        yield* setPlanStatus({
          ...planOwner,
          workspaceId,
          status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
          limitResetsAt: new Date(Duration.toMillis(Duration.hours(2))),
          savedBy: new Date(0),
          now: new Date(0),
          subscriptionId: planId,
        });

        const made = yield* ensureChiefOfStaff(
          { userId: owner, workspaceId },
          {
            model: AGENT_DEFAULT_CHOICE.model,
            effort: AGENT_DEFAULT_CHOICE.effort,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
          },
        );

        const agentId = Option.getOrThrow(made);
        const agent = Option.getOrThrow(yield* readAgent(owner, agentId));
        const { opened, agentSessions } = fakeAgentSessions();
        const db = yield* Database;

        const introduced = introduceMadeManager(agentSessions, agentId, owner).pipe(
          Effect.provide(services),
        );

        yield* introduced;

        const unpaid = yield* db
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.conversationId, agent.conversationId));

        expect([opened.length, unpaid]).toEqual([0, []]);

        yield* connectAgentApiKeys(owner, {
          workspaceId,
          providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC],
        });
        yield* introduced;

        expect(opened.some((each) => each.conversationId === agent.conversationId)).toBe(true);
      }),
  );

  it.effect("Managers made with no face picked each wear an emoji of their own", () =>
    Effect.gen(function* () {
      const { owner, workspaceId } = yield* openConnectedWorkspace;
      const { agentSessions } = fakeAgentSessions();

      const faces = yield* Effect.forEach(["Billing", "Releases", "Docs"], (name) =>
        Effect.gen(function* () {
          const made = yield* startManager(agentSessions, owner, {
            idempotencyKey: randomUUID(),
            workspaceId,
            name,
            runsOn: { machine: AGENT_MACHINE.VERCEL },
            model: AGENT_DEFAULT_CHOICE.model,
            effort: "high",
          }).pipe(Effect.provide(services));

          return Option.getOrThrow(yield* readAgent(owner, made.agent.id)).face;
        }),
      );

      assert.ok(faces.every((face) => face?.emoji !== undefined && face.glyph === undefined));
      assert.equal(new Set(faces.map((face) => `${face?.color} ${face?.emoji}`)).size, 3);
    }),
  );

  it.effect(
    "a Manager and a coding agent each take their creator's Default permissions, while an automated start stays in Full access",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const { agentSessions } = fakeAgentSessions();
        yield* writeMemberPreferences(yield* memberDb(owner), workspaceId, {
          agentPermissionMode: AGENT_PERMISSION_MODE.ASK,
        });

        const manager = yield* startManager(agentSessions, owner, {
          idempotencyKey: randomUUID(),
          workspaceId,
          name: "Billing",
          runsOn: { machine: AGENT_MACHINE.VERCEL },
          model: AGENT_DEFAULT_CHOICE.model,
          effort: "high",
        }).pipe(Effect.provide(services));

        const coder = yield* startAgent(
          agentSessions,
          owner,
          yield* promptAsk(owner, workspaceId),
        ).pipe(Effect.provide(services));

        const automated = yield* startAgent(agentSessions, owner, {
          taskId: null,
          workspaceId,
          repository: null,
          prompt: TASK,
          idempotencyKey: randomUUID(),
          choice: undefined,
          automationOrigin: {
            name: "Nightly check",
            firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 1_000 },
            prompt: TASK,
          },
        }).pipe(Effect.provide(services));

        const modes = yield* Effect.forEach(
          [manager.agent.id, coder.agent.id, automated.agent.id],
          (id) =>
            Effect.map(
              readAgent(owner, id),
              (stored) =>
                Option.getOrThrow(stored).permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS,
            ),
        );

        expect(modes).toEqual([
          AGENT_PERMISSION_MODE.ASK,
          AGENT_PERMISSION_MODE.ASK,
          AGENT_PERMISSION_MODE.FULL_ACCESS,
        ]);
      }),
  );

  it.effect(
    "a Manager made on a teammate's Mac is that Mac's owner's, and its first turn opens on its introduction",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const teammate = yield* openGithubUser();
        yield* joinWorkspace(workspaceId, teammate);
        const studio = randomUUID();
        yield* registerDevice(teammate, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
        yield* saveCommandDeviceSettings(yield* memberDb(teammate), studio, {
          commandMode: MACHINE_COMMAND_MODE.ASK,
          alwaysAllowedApps: [],
        });
        const { opened, agentSessions } = fakeAgentSessions();

        const started = yield* startManager(agentSessions, owner, {
          idempotencyKey: randomUUID(),
          workspaceId,
          name: "Billing",
          repositories: [],
          runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
          model: AGENT_DEFAULT_CHOICE.model,
          effort: "high",
          face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PEACH },
          instructions: "",
        }).pipe(Effect.provide(services));

        const agent = Option.getOrThrow(yield* readAgent(teammate, started.agent.id));

        assert.deepEqual([agent.userId, agent.deviceId], [teammate, studio]);
        assert.ok(
          opened.some((each) => each.conversationId === agent.conversationId),
          "its introduction opened its first turn",
        );
      }),
  );

  it.effect(
    "a Start on a Mac that runs VMs is placed on the host provider there with no experiment, paid as a cloud agent and never asked for the Mac's own sign-ins, even for a model no sign-in runs, while a Mac that has not reported whether it runs VMs, or reports it cannot, starts a folder agent there whose conversation says why once",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const { agentSessions } = fakeAgentSessions();
        const analytics = recordingProductAnalytics();
        const runsVms = randomUUID();
        const unreported = randomUUID();
        const noKvm = randomUUID();
        yield* registerDevice(owner, {
          id: runsVms,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
        });
        yield* registerDevice(owner, {
          id: unreported,
          name: "Laptop",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
        yield* registerDevice(owner, {
          id: noKvm,
          name: "Server",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
          vmsUnavailable: DEVICE_VMS_UNAVAILABLE.NO_KVM,
        });

        const conversationOf = (conversationId: string) =>
          Effect.gen(function* () {
            const db = yield* Database;

            const rows = yield* db
              .select({ parts: messages.parts })
              .from(messages)
              .where(eq(messages.conversationId, conversationId));

            return {
              notices: rows.flatMap((row) =>
                row.parts.flatMap((part) =>
                  part.type === FOLDER_FALLBACK_PART && "data" in part ? [part.data] : [],
                ),
              ),
              namesMac: /Studio|Laptop|Server/u.test(JSON.stringify(rows)),
            };
          });

        const placedOn = (deviceId: string, model?: string) =>
          Effect.gen(function* () {
            const ask = yield* promptAsk(owner, workspaceId);

            const start = startAgent(agentSessions, owner, {
              ...ask,
              choice: model === undefined ? undefined : { model, effort: "high" },
              runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
            }).pipe(Effect.provide(Layer.merge(services, analytics.layer)));

            const started = yield* start;
            yield* start;
            const agent = Option.getOrThrow(yield* readAgent(owner, started.agent.id));
            const routing = Option.getOrThrow(yield* readAgentRouting(owner, started.agent.id));

            return {
              placed: [agent.deviceId, agent.sandboxProvider, routing.payer],
              ...(yield* conversationOf(agent.conversationId)),
            };
          });

        const inVm = yield* placedOn(runsVms);
        const unreportedFolder = yield* placedOn(unreported);
        const noKvmFolder = yield* placedOn(noKvm);

        assert.deepEqual(inVm, {
          placed: [runsVms, SANDBOX_PROVIDER.HOST, AGENT_PAYER.API_KEY],
          notices: [],
          namesMac: false,
        });
        assert.deepEqual(
          (yield* placedOn(runsVms, API_KEY_ONLY_MODEL)).placed,
          [runsVms, SANDBOX_PROVIDER.HOST, AGENT_PAYER.API_KEY],
          "a model no Mac sign-in runs starts in the VM on the member's key, as in the cloud",
        );
        assert.deepEqual(
          [unreportedFolder, noKvmFolder].map(({ placed, notices, namesMac }) => [
            placed.slice(0, 2),
            notices,
            namesMac,
          ]),
          [
            [
              [unreported, null],
              [{ ownerId: owner, deviceId: unreported, vmsUnavailable: null }],
              false,
            ],
            [
              [noKvm, null],
              [
                {
                  ownerId: owner,
                  deviceId: noKvm,
                  vmsUnavailable: DEVICE_VMS_UNAVAILABLE.NO_KVM,
                },
              ],
              false,
            ],
          ],
          "each folder agent's conversation holds the reason once, though its Start was sent twice, and names no Mac, so no reader of it, a teammate included, is handed the Mac's name",
        );

        assert.deepEqual(
          analytics.recorded
            .filter((event) => event.name === SERVER_EVENT.HOST_FOLDER_FALLBACK)
            .map((event) => event.properties),
          [{ reason: SERVER_HOST_VMS_UNREPORTED }, { reason: DEVICE_VMS_UNAVAILABLE.NO_KVM }],
          "each folder fallback is counted with why the Mac ran no VM",
        );
        assert.deepEqual(
          analytics.recorded
            .filter((event) => event.name === SERVER_EVENT.AGENT_START)
            .map(({ properties }) => ("machine" in properties ? properties.machine : undefined)),
          Array.from({ length: 4 }, () => AGENT_MACHINE.DEVICE),
          "each Start is counted as on a device, naming none",
        );
      }),
  );

  it.effect(
    "with the refuse fallback, a Start on a Mac that has not reported whether it runs VMs, or reports it cannot, is refused with the Mac's name and its reason and starts nothing, never placed as a folder agent",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const { opened, agentSessions } = fakeAgentSessions();
        const unreported = randomUUID();
        const noKvm = randomUUID();
        yield* registerDevice(owner, {
          id: unreported,
          name: "Laptop",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
        yield* registerDevice(owner, {
          id: noKvm,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
          vmsUnavailable: DEVICE_VMS_UNAVAILABLE.NO_KVM,
        });

        const refusalOn = (deviceId: string) =>
          Effect.gen(function* () {
            const ask = yield* promptAsk(owner, workspaceId);

            const started = yield* Effect.result(
              startAgent(agentSessions, owner, {
                ...ask,
                runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
              }).pipe(
                Effect.provide(services),
                Effect.provideService(DeviceWithoutVms, HOST_VM_FALLBACK.REFUSE),
              ),
            );

            assert.ok(Result.isFailure(started));

            return started.failure;
          });

        const unreportedRefusal = yield* refusalOn(unreported);
        const noKvmRefusal = yield* refusalOn(noKvm);

        assert.deepEqual(
          unreportedRefusal,
          localAgentRefused(LOCAL_AGENT_REFUSAL.VMS_UNREPORTED, { name: "Laptop" }),
        );
        assert.equal(
          startRefusalWords(unreportedRefusal),
          `Not started: the device it would run on has not yet reported whether it can run VMs. Try again in a moment; if it keeps saying so, ask the member to update its host, or start it in the cloud with runsOn {"machine":"vercel"}.`,
        );
        assert.deepEqual(
          noKvmRefusal,
          localAgentRefused(LOCAL_AGENT_REFUSAL.VMS_UNAVAILABLE, {
            name: "Studio",
            vmsUnavailable: DEVICE_VMS_UNAVAILABLE.NO_KVM,
          }),
        );
        assert.equal(
          startRefusalWords(noKvmRefusal),
          'Not started: VMs unavailable on Studio: it has no hypervisor. Start it in the cloud with runsOn {"machine":"vercel"}, or on another machine.',
        );
        assert.equal(opened.length, 0);
      }),
  );

  it.effect(
    "with a Mac without VMs refused, a Start on a Mac that cannot run VMs for a reason this build does not know is refused as VMs unavailable, without a reason",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const { opened, agentSessions } = fakeAgentSessions();
        const refusing = randomUUID();
        yield* registerDevice(owner, {
          id: refusing,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
        yield* Database.use((db) =>
          db
            .update(device)
            .set({ vmsUnavailable: sql`'no-nested-virtualization'` })
            .where(eq(device.id, refusing)),
        );
        const ask = yield* promptAsk(owner, workspaceId);

        const started = yield* Effect.result(
          startAgent(agentSessions, owner, {
            ...ask,
            runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: refusing },
          }).pipe(
            Effect.provide(services),
            Effect.provideService(DeviceWithoutVms, HOST_VM_FALLBACK.REFUSE),
          ),
        );

        assert.ok(Result.isFailure(started));
        assert.deepEqual(
          started.failure,
          localAgentRefused(LOCAL_AGENT_REFUSAL.VMS_UNAVAILABLE, { name: "Studio" }),
        );
        assert.equal(opened.length, 0);
      }),
  );

  it.effect(
    "an agent in the cloud or in a VM on a Mac works in its repository's folder where the workspace has that one alone, and in the folder holding them all where it has more",
    () =>
      Effect.gen(function* () {
        const installation: InstallationFixture = {
          id: 8_900,
          login: RELAY.owner,
          accountId: 80_900,
          repositories: [RELAY, { owner: RELAY.owner, name: "Api" }],
        };

        const one = yield* openConnectedWorkspace;
        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* connectAgentApiKeys(owner);
        yield* connectWorkspaceGitHub(workspaceId, installation);

        const cwdIn = (userId: string, organizationId: string, repository?: string | null) =>
          Effect.gen(function* () {
            const { agentSessions } = fakeAgentSessions();
            const studio = randomUUID();
            yield* registerDevice(userId, {
              id: studio,
              name: "Studio",
              ...DEVICE_LAYOUT,
              capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
            });

            const ask = {
              ...(yield* promptAsk(userId, organizationId)),
              repository: repository === undefined ? RELAY_REPOSITORY : repository,
            };

            const inCloud = yield* startAgent(agentSessions, userId, ask);

            const onMac = yield* startAgent(agentSessions, userId, {
              ...ask,
              idempotencyKey: randomUUID(),
              runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
            });

            return yield* Effect.forEach([inCloud, onMac], ({ agent }) =>
              Effect.map(readAgent(userId, agent.id), (read) => Option.getOrThrow(read).cwd),
            );
          }).pipe(
            Effect.provide(
              Layer.merge(githubReaching([...INSTALLATIONS, installation]).layer, catalog),
            ),
          );

        expect(yield* cwdIn(one.owner, one.workspaceId)).toEqual([
          "/workspace/acme/relay",
          "/workspace/acme/relay",
        ]);
        expect(yield* cwdIn(one.owner, one.workspaceId, null)).toEqual([
          "/workspace/acme/relay",
          "/workspace/acme/relay",
        ]);
        expect(yield* cwdIn(owner, workspaceId)).toEqual(["/workspace", "/workspace"]);
        expect(yield* cwdIn(owner, workspaceId, null)).toEqual(["/workspace", "/workspace"]);
      }),
  );

  it.effect(
    "an agent in a folder on a Mac that makes a worktree per repository works in its own folder there by the cloud's rule, and on an older Mac keeps the one checkout",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const { agentSessions } = fakeAgentSessions();

        const startedOn = (capabilities: readonly DeviceCapability[]) =>
          Effect.gen(function* () {
            const deviceId = randomUUID();
            yield* registerDevice(owner, {
              id: deviceId,
              name: "Studio",
              ...DEVICE_LAYOUT,
              capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN, ...capabilities],
            });
            const ask = yield* promptAsk(owner, workspaceId);

            const started = yield* startAgent(agentSessions, owner, {
              ...ask,
              repository: RELAY_REPOSITORY,
              runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
            }).pipe(Effect.provide(services));

            return Option.getOrThrow(yield* readAgent(owner, started.agent.id));
          });

        const apart = yield* startedOn([DEVICE_CAPABILITY.REPOSITORY_WORKTREES]);
        const older = yield* startedOn([]);

        expect(apart.cwd).toBe(`${DEVICE_LAYOUT.home}/.vespin/agents/${apart.id}/acme/relay`);
        expect(older.cwd).toBeNull();
      }),
  );

  it.effect(
    "an agent started on a Mac from a branch of a repository, with none of its own, is placed in its folder there with the branch recorded for its launch to make the worktree at",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, installation } = yield* openConnectedWorkspace;
        const { agentSessions } = fakeAgentSessions();
        const deviceId = randomUUID();
        yield* registerDevice(owner, {
          id: deviceId,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN, DEVICE_CAPABILITY.REPOSITORY_WORKTREES],
        });

        const github = githubReaching([installation], undefined, undefined, (request) =>
          new URL(request.url).pathname.includes("/git/ref/heads")
            ? Response.json({ object: { type: "commit", sha: "a".repeat(40) } })
            : undefined,
        );

        const started = yield* startAgent(agentSessions, owner, {
          ...(yield* promptAsk(owner, workspaceId)),
          base: { repository: RELAY_REPOSITORY, branch: "luke/expiry" },
          runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
        }).pipe(Effect.provide(Layer.merge(github.layer, catalog)));

        const agent = Option.getOrThrow(yield* readAgent(owner, started.agent.id));
        const repositories = yield* readAgentRepositories(owner, agent.id);
        expect(agent.repository).toBeNull();
        expect(agent.cwd).toBe(`${DEVICE_LAYOUT.home}/.vespin/agents/${agent.id}/acme/relay`);
        assert.deepEqual(
          repositories.map((each) => [each.repository, each.baseBranch]),
          [[RELAY_REPOSITORY, "luke/expiry"]],
        );
      }),
  );

  it.effect(
    "an agent forked onto the saved disk of one from before repositories had their own folders keeps that disk's layout",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const { agentSessions } = fakeAgentSessions();
        const ask = yield* promptAsk(owner, workspaceId);
        const started = yield* startAgent(agentSessions, owner, ask).pipe(Effect.provide(services));
        const source = started.agent;
        const db = yield* Database;
        yield* db.update(agentTable).set({ cwd: null }).where(eq(agentTable.id, source.id));
        yield* sandboxPutAway(owner, source);

        const continued = yield* startAgent(agentSessions, owner, {
          ...ask,
          prompt: undefined,
          from: { agentId: source.id },
          idempotencyKey: randomUUID(),
        }).pipe(Effect.provide(services));

        const agent = Option.getOrThrow(yield* readAgent(owner, continued.agent.id));
        expect(agent.startedFrom?.snapshot).toBeDefined();
        expect(agent.cwd).toBeNull();
      }),
  );

  it.effect(
    "a cloud agent whose put-away sandbox holds its work, continued into a VM on a Mac, has that work copied from the sandbox to a branch it starts on, since the VM cannot open the sandbox",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const { agentSessions } = fakeAgentSessions();
        const studio = randomUUID();
        yield* registerDevice(owner, {
          id: studio,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
        });
        const ask = yield* promptAsk(owner, workspaceId);

        const started = yield* startAgent(agentSessions, owner, {
          ...ask,
          repository: RELAY_REPOSITORY,
        }).pipe(Effect.provide(services));

        const source = started.agent;
        yield* sandboxPutAway(owner, source);

        const continued = yield* startAgent(agentSessions, owner, {
          ...ask,
          prompt: undefined,
          from: { agentId: source.id },
          idempotencyKey: randomUUID(),
          runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
        }).pipe(Effect.provide(services));

        const agent = Option.getOrThrow(yield* readAgent(owner, continued.agent.id));
        const pushed = agent.startedFrom?.branch;
        assert.ok(
          pushed !== undefined &&
            sandboxes.state.commands.some((each) => agentUserAsk(each.ask)?.args[3] === pushed),
          "the copy ran in the source's saved sandbox",
        );
        assert.deepEqual(
          [
            agent.machine,
            agent.sandboxProvider,
            agent.startedFrom?.branch,
            agent.startedFrom?.snapshot,
          ],
          [AGENT_MACHINE.DEVICE, SANDBOX_PROVIDER.HOST, pushed, undefined],
        );
      }),
  );

  it.effect(
    "an agent with no repository of its own, continued from the cloud onto a Mac, has each repository it left work in copied to a branch it is told of, one it never touched left alone, one only its member's token reaches pushed without that token entering the sandbox, and hands those branches on when it is continued before taking them up",
    (t) =>
      Effect.gen(function* () {
        const root = yield* Effect.promise(() => temporaryDirectory(t, "workspace-"));
        const relay = workspaceCheckout(root, "acme/relay");
        const api = workspaceCheckout(root, "acme/api");
        const site = workspaceCheckout(root, "acme/site");
        writeFileSync(join(relay.checkout, "invites.ts"), "export const ttl = 7;\n");
        writeFileSync(join(api.checkout, "mailer.ts"), "export const from = 'b';\n");
        api.sh(api.checkout, "git", "commit", "--quiet", "-am", "Send from b");

        const installation: InstallationFixture = {
          id: 8_901,
          login: RELAY.owner,
          accountId: 80_901,
          repositories: ["Relay", "Api", "Site"].map((name) => ({ owner: RELAY.owner, name })),
        };

        const side = { owner: GITHUB_FIXTURE_MEMBER.LOGIN, name: "side" };
        const sideName = `${side.owner}/${side.name}`;
        const onToken = workspaceCheckout(root, sideName);
        writeFileSync(join(onToken.checkout, "invites.ts"), "export const ttl = 9;\n");

        const github = githubReaching([installation], GITHUB_APP_WITH_TOKENS, {}, (request) =>
          new URL(request.url).pathname.toLowerCase() === `/repos/${sideName}` &&
          request.headers.get("authorization") === `Bearer ${GITHUB_FIXTURE_MEMBER.TOKEN}`
            ? Response.json(memberRepositoryJson(side, true))
            : undefined,
        );

        const deployed = Layer.succeed(HostedEnvironment, {
          ...noHostedEnvironment,
          providerKeyEncryptionKeys: AGENT_KEY_RING,
          deploymentOrigin: "https://vespin.example",
        });

        const reaching = Layer.mergeAll(github.layer, catalog, deployed);
        const owner = yield* openTokenMember();
        const workspaceId = yield* openWorkspace(owner);
        yield* addWorkspaceTokenRepositories(
          yield* memberDb(owner),
          workspaceId,
          [sideName],
          new Date(0),
        );
        yield* connectAgentApiKeys(owner);
        yield* connectWorkspaceGitHub(workspaceId, installation);
        const deviceId = randomUUID();
        yield* registerDevice(owner, {
          id: deviceId,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN, DEVICE_CAPABILITY.REPOSITORY_WORKTREES],
        });
        const { opened, agentSessions } = fakeAgentSessions();
        const ask = yield* promptAsk(owner, workspaceId, null);
        const started = yield* startAgent(agentSessions, owner, ask).pipe(Effect.provide(reaching));
        yield* sandboxPutAway(owner, started.agent);
        workspaceRoot = root;
        t.onTestFinished(() => {
          workspaceRoot = undefined;
        });

        const continuedOnMac = (agentId: string) =>
          Effect.gen(function* () {
            const made = yield* startAgent(agentSessions, owner, {
              ...ask,
              prompt: undefined,
              from: { agentId },
              idempotencyKey: randomUUID(),
              runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId },
            }).pipe(Effect.provide(reaching));

            return {
              agent: Option.getOrThrow(yield* readAgent(owner, made.agent.id)),
              told: JSON.stringify(opened.at(-1)),
            };
          });

        const onMac = yield* continuedOnMac(started.agent.id);
        const copies = onMac.agent.startedFrom?.copies ?? [];
        const branch = copies[0]?.branch;
        assert.ok(branch !== undefined);

        const named = ["Acme/Relay", "Acme/Api", sideName].map((repository) => ({
          repository,
          branch,
        }));

        expect(copies).toHaveLength(3);
        expect(copies).toEqual(expect.arrayContaining(named));

        expect(relay.sh(relay.remote, "git", "show", `${branch}:invites.ts`)).toBe(
          "export const ttl = 7;",
        );
        expect(api.sh(api.remote, "git", "show", `${branch}:mailer.ts`)).toBe(
          "export const from = 'b';",
        );
        expect(onToken.sh(onToken.remote, "git", "show", `${branch}:invites.ts`)).toBe(
          "export const ttl = 9;",
        );

        const basic = Buffer.from(
          `${GITHUB_FIXTURE_MEMBER.LOGIN}:${GITHUB_FIXTURE_MEMBER.TOKEN}`,
        ).toString("base64");

        const handed = JSON.stringify(sandboxes.state.commands.map(({ ask: ran }) => ran));
        expect(handed).toContain("/api/sandbox/git-proxy/");
        expect(handed).not.toContain(GITHUB_FIXTURE_MEMBER.TOKEN);
        expect(handed).not.toContain(basic);
        expect(site.sh(site.remote, "git", "branch", "--list", branch)).toBe("");

        const again = yield* continuedOnMac(onMac.agent.id);
        expect(again.agent.startedFrom?.copies).toEqual(copies);

        for (const { told } of [onMac, again]) {
          expect(told).toContain("In `Acme/Relay`");
          expect(told).toContain("In `Acme/Api`");
          expect(told).toContain(branch);
          expect(told).not.toContain("In `Acme/Site`");
        }
      }),
  );

  it.effect(
    "on a Preview, an admin's Start on a Mac's VM is refused as missing a credential whether its saved key or only the deployment's stand-in key would pay, since the stand-in never reaches the Mac and a Preview never falls back to a saved key, while the same Start in the cloud goes on the stand-in",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const db = yield* Database;
        yield* db.update(user).set({ role: USER_ROLE.ADMIN }).where(eq(user.id, owner));
        const { opened, agentSessions } = fakeAgentSessions();
        const studio = randomUUID();
        yield* registerDevice(owner, {
          id: studio,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
        });

        const preview = Layer.succeed(HostedEnvironment, {
          ...noHostedEnvironment,
          providerKeyEncryptionKeys: Redacted.make(`1:${Buffer.alloc(32, 9).toString("base64")}`),
          previewApiKeys: {
            [PROVIDER_KEY_PROVIDER.ANTHROPIC]: Redacted.make("sk-ant-preview-stand-in-1111"),
          },
          onPreview: true,
        });

        const startedOn = (runsOn: StartAsk["runsOn"]) =>
          Effect.flatMap(promptAsk(owner, workspaceId), (ask) =>
            Effect.result(
              startAgent(agentSessions, owner, { ...ask, runsOn }).pipe(
                Effect.provide(Layer.merge(services, preview)),
              ),
            ),
          );

        const inCloud = yield* startedOn({ machine: AGENT_MACHINE.VERCEL });
        const openedBefore = opened.length;
        const keySaved = yield* startedOn({ machine: AGENT_MACHINE.DEVICE, deviceId: studio });
        yield* removeProviderKey(
          yield* memberDb(owner),
          workspaceId,
          PROVIDER_KEY_PROVIDER.ANTHROPIC,
          PROVIDER_KEY_KIND.API_KEY,
        );
        const standInOnly = yield* startedOn({ machine: AGENT_MACHINE.DEVICE, deviceId: studio });

        assert.ok(Result.isSuccess(inCloud), "the cloud agent goes on the stand-in");
        assert.ok(Result.isFailure(keySaved));
        assert.deepEqual(keySaved.failure, credentialMissing(MODEL_PROVIDER.ANTHROPIC));
        assert.ok(Result.isFailure(standInOnly));
        assert.deepEqual(standInOnly.failure, credentialMissing(MODEL_PROVIDER.ANTHROPIC));
        assert.equal(opened.length, openedBefore, "neither refused Start opens a session");
      }),
  );

  it.effect(
    "a Start on a Mac's VM whose only key for the model goes through a gateway only the member's network reaches is placed in the VM, as in the cloud, for its turn to be refused as unreached rather than the Start as having no key",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const db = yield* Database;
        const { agentSessions } = fakeAgentSessions();
        const studio = randomUUID();
        yield* registerDevice(owner, {
          id: studio,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
        });
        yield* db
          .update(accountProviderKey)
          .set({ baseUrl: "http://192.168.1.20:8317" })
          .where(
            and(
              eq(accountProviderKey.userId, owner),
              eq(accountProviderKey.provider, PROVIDER_KEY_PROVIDER.ANTHROPIC),
            ),
          );

        const deployed = Layer.succeed(HostedEnvironment, {
          ...noHostedEnvironment,
          providerKeyEncryptionKeys: AGENT_KEY_RING,
        });

        const started = yield* Effect.flatMap(promptAsk(owner, workspaceId), (ask) =>
          Effect.result(
            startAgent(agentSessions, owner, {
              ...ask,
              runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
            }).pipe(Effect.provide(Layer.merge(services, deployed))),
          ),
        );

        assert.ok(Result.isSuccess(started));
        const agent = Option.getOrThrow(yield* readAgent(owner, started.success.agent.id));
        assert.deepEqual([agent.deviceId, agent.sandboxProvider], [studio, SANDBOX_PROVIDER.HOST]);
      }),
  );

  it.effect(
    "an agent started from a branch of a repository hands that branch to the agent that continues it, and once it is gone from GitHub leaves it out and answers a retry of the start with the agent made",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, installation } = yield* openConnectedWorkspace;
        const { agentSessions } = fakeAgentSessions();
        let standing = true;

        const github = githubReaching([installation], undefined, undefined, (request) =>
          standing && new URL(request.url).pathname.includes("/git/ref/heads")
            ? Response.json({ object: { type: "commit", sha: "a".repeat(40) } })
            : undefined,
        );

        const reaching = Layer.merge(github.layer, catalog);
        const ask = yield* promptAsk(owner, workspaceId);

        const basesOf = (agentId: string) =>
          Effect.map(readAgentRepositories(owner, agentId), (repositories) =>
            repositories.map((each) => [each.repository, each.baseBranch]),
          );

        const continuedFrom = (agentId: string) =>
          Effect.map(
            startAgent(agentSessions, owner, {
              ...ask,
              prompt: undefined,
              from: { agentId },
              idempotencyKey: randomUUID(),
            }).pipe(Effect.provide(reaching)),
            (started) => started.agent.id,
          );

        const branched = startAgent(agentSessions, owner, {
          ...ask,
          base: { repository: RELAY_REPOSITORY, branch: "luke/expiry" },
        }).pipe(Effect.provide(reaching));

        const first = yield* branched;

        const second = yield* continuedFrom(first.agent.id);
        assert.deepEqual(yield* basesOf(second), [[RELAY_REPOSITORY, "luke/expiry"]]);

        standing = false;
        const third = yield* continuedFrom(second);
        assert.deepEqual(yield* basesOf(third), []);
        const again = yield* branched;
        assert.deepEqual([again.created, again.agent.id], [false, first.agent.id]);
      }),
  );

  it.effect(
    "an agent that has a repository, continued from a branch, takes the branch in its own and is refused one in a repository only the member's token reaches, which an agent with none may start from once the workspace lists it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openTokenMember();
        const workspaceId = yield* openWorkspace(owner);
        yield* connectAgentApiKeys(owner);
        const side = { owner: GITHUB_FIXTURE_MEMBER.LOGIN, name: "side" };
        const sideName = `${side.owner}/${side.name}`;
        const installation = INSTALLATIONS[installationsConnected++];
        assert.ok(installation);
        yield* connectWorkspaceGitHub(workspaceId, installation);

        const github = githubReaching([installation], GITHUB_APP_WITH_TOKENS, {}, (request) => {
          const { pathname } = new URL(request.url);

          if (pathname.includes("/git/ref/heads")) {
            return Response.json({ object: { type: "commit", sha: "a".repeat(40) } });
          }

          return pathname.toLowerCase() === `/repos/${sideName}` &&
            request.headers.get("authorization") === `Bearer ${GITHUB_FIXTURE_MEMBER.TOKEN}`
            ? Response.json(memberRepositoryJson(side, true))
            : undefined;
        });

        const { agentSessions } = fakeAgentSessions();
        const ask = yield* promptAsk(owner, workspaceId);

        const start = (asked: Partial<Pick<StartAsk, "prompt" | "from" | "base" | "repository">>) =>
          startAgent(agentSessions, owner, {
            ...ask,
            idempotencyKey: randomUUID(),
            ...asked,
          }).pipe(Effect.provide(Layer.merge(github.layer, catalog)));

        const source = (yield* start({ repository: RELAY_REPOSITORY })).agent;
        const continued = { prompt: undefined, from: { agentId: source.id } };
        const sideBase = { repository: sideName, branch: "main" };

        const refused = yield* Effect.result(start({ ...continued, base: sideBase }));
        assert.ok(Result.isFailure(refused));
        assert.equal(refused.failure, HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE);

        const basesOf = (agentId: string) =>
          Effect.map(readAgentRepositories(owner, agentId), (repositories) =>
            repositories.map((each) => [each.repository, each.baseBranch]),
          );

        const own = yield* start({ ...continued, base: { branch: "luke/expiry" } });
        assert.deepEqual(yield* basesOf(own.agent.id), [[RELAY_REPOSITORY, "luke/expiry"]]);

        const unlisted = yield* Effect.result(start({ base: sideBase }));
        assert.ok(Result.isFailure(unlisted));
        assert.equal(unlisted.failure, HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE);

        yield* addWorkspaceTokenRepositories(
          yield* memberDb(owner),
          workspaceId,
          [sideName],
          new Date(0),
        );
        const alone = yield* start({ base: sideBase });
        assert.deepEqual(yield* basesOf(alone.agent.id), [[sideName, "main"]]);
      }),
  );

  it.effect(
    "a Start from a branch of a repository a member unchecked in the workspace is refused as not reachable and starts nothing",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const ask = yield* promptAsk(owner, workspaceId);
        yield* setAppRepositoriesChecked(
          yield* memberDb(owner),
          workspaceId,
          [
            {
              id: repositoryIdOf(RELAY),
              fullName: `${RELAY.owner}/${RELAY.name}`,
              updatedAt: new Date(0),
            },
          ],
          false,
          new Date(1),
        );
        const { opened, agentSessions } = fakeAgentSessions();

        const refused = yield* Effect.result(
          startAgent(agentSessions, owner, { ...ask, base: { branch: "main" } }).pipe(
            Effect.provide(services),
          ),
        );

        assert.ok(Result.isFailure(refused));
        assert.deepEqual(
          refused.failure,
          repositoryNotReachable({
            reason: REPOSITORY_UNREACHED.UNCHECKED,
            repository: RELAY_REPOSITORY,
          }),
        );
        assert.equal(opened.length, 0);
      }),
  );

  it.effect(
    "a member who did not make the task starts one on it, and an account outside its workspace starts nothing and opens no session",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const ask = yield* promptAsk(owner, workspaceId);
        const teammate = yield* openGithubUser();
        yield* joinWorkspace(workspaceId, teammate);
        yield* connectAgentApiKeys(teammate);
        const outsider = yield* openGithubUser();
        yield* openWorkspace(outsider);
        yield* connectAgentApiKeys(outsider);
        const { opened, agentSessions } = fakeAgentSessions();

        const theirs = yield* startAgent(agentSessions, teammate, ask).pipe(
          Effect.provide(services),
        );

        const refused = yield* Effect.result(
          startAgent(agentSessions, outsider, { ...ask, idempotencyKey: randomUUID() }).pipe(
            Effect.provide(services),
          ),
        );

        assert.equal(theirs.agent.organizationId, workspaceId);
        assert.ok(Result.isFailure(refused));
        assert.equal(refused.failure, HOSTED_REFUSAL.NOT_FOUND);
        assert.equal(opened.length, 1, "only the member's Start opened a session");
      }),
  );

  it.effect(
    "a Start that names no model, by a member with only a Cursor key, runs on Composer",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* connectAgentApiKeys(owner, { providers: [PROVIDER_KEY_PROVIDER.CURSOR] });

        const choice = yield* acceptedAgentChoice(owner, workspaceId, undefined).pipe(
          Effect.provide(services),
        );

        assert.equal(choice.model, "cursor/composer-2.5");
      }),
  );

  it.effect(
    "a Start on a Mac that names no model, by a member whose only key is Gemini's, runs on a model that Mac runs",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* connectAgentApiKeys(owner, { providers: [PROVIDER_KEY_PROVIDER.GOOGLE] });
        const installation = INSTALLATIONS[installationsConnected++];
        assert.ok(installation);
        yield* connectWorkspaceGitHub(workspaceId, installation);
        const studio = randomUUID();

        yield* registerDevice(owner, {
          id: studio,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
        const { agentSessions } = fakeAgentSessions();

        const started = yield* startAgent(agentSessions, owner, {
          taskId: null,
          workspaceId,
          repository: RELAY_REPOSITORY,
          prompt: TASK,
          idempotencyKey: randomUUID(),
          choice: undefined,
          runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
        }).pipe(Effect.provide(withGemini));

        assert.deepEqual(
          [started.agent.model, started.agent.deviceId],
          [AGENT_DEFAULT_CHOICE.model, studio],
        );
      }),
  );

  it.effect(
    "a Start on a Mac that names no model passes over a saved default that Mac's sign-in cannot run",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* writeMemberPreferences(yield* memberDb(owner), workspaceId, {
          agent: { model: ULTRAFAST, effort: "medium" },
        });
        yield* connectAgentApiKeys(owner, { providers: [PROVIDER_KEY_PROVIDER.OPENAI] });
        const installation = INSTALLATIONS[installationsConnected++];
        assert.ok(installation);
        yield* connectWorkspaceGitHub(workspaceId, installation);
        const studio = randomUUID();

        yield* registerDevice(owner, {
          id: studio,
          name: "Studio",
          ...DEVICE_LAYOUT,
          codexExecutable: "/opt/homebrew/bin/codex",
          capabilities: [DEVICE_CAPABILITY.GITHUB_SIGN_IN],
        });
        const { agentSessions } = fakeAgentSessions();

        const started = yield* startAgent(agentSessions, owner, {
          taskId: null,
          workspaceId,
          repository: RELAY_REPOSITORY,
          prompt: TASK,
          idempotencyKey: randomUUID(),
          choice: undefined,
          runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
        }).pipe(Effect.provide(withUltrafast));

        assert.deepEqual(
          [started.agent.model, started.agent.deviceId],
          [AGENT_DEFAULT_CHOICE.model, studio],
        );
      }),
  );

  it.effect(
    "an agent a member starts from a Manager's row is that Manager's own, its first line the member's words and a note to report to the Manager, and the Manager is not woken by the start",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const { opened, agentSessions } = fakeAgentSessions();

        const made = yield* startManager(agentSessions, owner, {
          idempotencyKey: randomUUID(),
          workspaceId,
          name: "Marketing",
          runsOn: { machine: AGENT_MACHINE.VERCEL },
          model: AGENT_DEFAULT_CHOICE.model,
          effort: "high",
        }).pipe(Effect.provide(services));

        const manager = Option.getOrThrow(yield* readAgent(owner, made.agent.id));

        const task = yield* createTask(owner, {
          organizationId: workspaceId,
          repository: RELAY_REPOSITORY,
          managerAgentId: manager.id,
        });

        const before = opened.length;

        const asked = yield* requestedAsk(
          owner,
          { idempotencyKey: randomUUID(), prompt: TASK },
          { startedFor: manager },
        );

        const started = yield* startAgent(agentSessions, owner, {
          ...asked,
          taskId: task.id,
        }).pipe(Effect.provide(services));

        const agent = Option.getOrThrow(yield* readAgent(owner, started.agent.id));
        const handed = opened.slice(before);
        const db = yield* Database;

        const lines = yield* db
          .select({ sender: messages.sender, senderUserId: messages.senderUserId })
          .from(messages)
          .where(eq(messages.conversationId, agent.conversationId))
          .orderBy(asc(messages.seq));

        expect(agent.startedByAgentId).toBe(manager.id);
        expect(handed.map((message) => message.conversationId)).toEqual([agent.conversationId]);
        expect(JSON.stringify(handed[0]?.message)).toContain(TASK);
        expect(JSON.stringify(handed[0]?.message)).toContain(`its agentId ${manager.id}`);
        expect(lines[0]).toEqual({ sender: MESSAGE_SENDER.MEMBER, senderUserId: owner });
      }),
  );
});
