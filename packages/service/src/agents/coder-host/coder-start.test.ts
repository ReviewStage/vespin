import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { readAgent, readAgentRouting } from "@repo/database/models/agent-store";
import { registerDevice, saveCommandDeviceSettings } from "@repo/database/models/device-store";
import { removeProviderKey } from "@repo/database/models/provider-key-store";
import {
  claimRuntimeSession,
  recordedRuntimeSession,
} from "@repo/database/models/recorded-session";
import { createTask } from "@repo/database/models/task-store";
import { setWorkspaceAppRepositoryChecked } from "@repo/database/models/workspace-unchecked-app-repository-store";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { user } from "@repo/database/schemas/auth";
import { device } from "@repo/database/schemas/device";
import { chatColumns, inboxMessage } from "@repo/database/schemas/inbox-message";
import { messages } from "@repo/database/schemas/storage";
import { DEVICE_LAYOUT, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  LOCAL_AGENT_REFUSAL,
} from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY, DEVICE_VMS_UNAVAILABLE } from "@repo/features/device-agent-wire";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MANAGER_TEMPLATE_DRAFT } from "@repo/features/manager-templates";
import type { ManagerCreateRequest } from "@repo/features/manager-wire";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { SANDBOX_STATUS } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { FOLDER_FALLBACK_PART } from "@repo/wire/ui-messages";
import { and, eq, sql } from "drizzle-orm";
import { Effect, Layer, Option, Redacted, Result } from "effect";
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
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../../testing/github-app-fake.js";
import { agentSandboxName } from "../agent-sandbox-open.js";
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
import { MANAGER_MAKER } from "./manager-intro.js";
import { startManager } from "./manager-start.js";
import { acceptedAgentChoice, type StartAsk, startAgent } from "./start.js";

const COPIED = { commit: "c".repeat(40), head: "a".repeat(40) } as const;

const sandboxes = memorySandbox({
  run: (ran) =>
    ran.ask.command === "sh"
      ? { exitCode: 0, stdout: `${COPIED.commit} ${COPIED.head}\n`, stderr: "" }
      : undefined,
});

const SUITE = Layer.merge(getTestDB(), sandboxes.layer);

const RELAY = { owner: "Acme", name: "Relay" } as const;
const RELAY_REPOSITORY = `${RELAY.owner}/${RELAY.name}`;

const INSTALLATIONS: readonly InstallationFixture[] = Array.from({ length: 19 }, (_, index) => ({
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
  yield* connectAgentApiKeys(owner);
  const workspaceId = yield* openWorkspace(owner);
  const installation = INSTALLATIONS[installationsConnected++];
  assert.ok(installation);
  yield* connectWorkspaceGitHub(workspaceId, installation);

  return { owner, workspaceId };
});

const promptAsk = (owner: string, workspaceId: string, repository = RELAY_REPOSITORY) =>
  Effect.map(
    createTask(owner, { organizationId: workspaceId, repository }),
    (made): StartAsk => ({
      taskId: made.id,
      prompt: TASK,
      idempotencyKey: randomUUID(),
      choice: undefined,
    }),
  );

it.layer(SUITE)("an agent started on a prompt", (it) => {
  it.effect(
    "a Start on no task opens one agent in the workspace on the repository it names, handed the prompt, a retry under its key opens nothing again, and an account outside the workspace starts nothing",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const outsider = yield* openGithubUser();
        yield* connectAgentApiKeys(outsider);
        yield* openWorkspace(outsider);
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
          startManager(
            agentSessions,
            owner,
            {
              id,
              idempotencyKey: randomUUID(),
              workspaceId,
              name: "Billing",
              runsOn: { machine: AGENT_MACHINE.VERCEL },
              model: AGENT_DEFAULT_CHOICE.model,
              effort: "high",
            },
            MANAGER_MAKER.MEMBER,
          ).pipe(Effect.provide(services)),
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
    "a Manager is made on no task as its creator's, named as asked, wearing the face picked, keeping the instructions written, in no repository whatever an older client's request names, its first turn opened on the script for those instructions, which its chat never shows, and an account outside the workspace makes none",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const outsider = yield* openGithubUser();
        yield* connectAgentApiKeys(outsider);
        yield* openWorkspace(outsider);
        const { opened, agentSessions } = fakeAgentSessions();

        const request: ManagerCreateRequest = {
          idempotencyKey: randomUUID(),
          workspaceId,
          name: "Billing",
          repositories: [RELAY_REPOSITORY],
          runsOn: { machine: AGENT_MACHINE.VERCEL },
          model: AGENT_DEFAULT_CHOICE.model,
          effort: "high",
          face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PEACH },
          instructions: "Triage billing bugs first.",
        };

        const made = (userId: string) =>
          Effect.result(
            startManager(agentSessions, userId, request, MANAGER_MAKER.MEMBER).pipe(
              Effect.provide(services),
            ),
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
            "Before you write anything, read what this workspace did over the last 30 days with the tools you already have: `gh` in its repositories for pull requests and CI runs in that window, filtered by date, skipping any repository it cannot read; `list_agents` and `list_tasks` for what its members are working on, which carry no dates, so count nothing from them as recent; and the workspace's issue trackers and error monitors among its integrations, such as Linear or Sentry.",
            "Never read a member's own mail, files, calendar, or notes for this, and quote nothing private: this chat is read by the workspace.",
            "From it, choose three jobs you could own from today, each a standing responsibility drawn from where work piled up, broke, or waited.",
            "Keep each job within what your instructions have you own.",
            "Where the workspace has no history to read, choose the jobs your instructions describe.",
            "Then send exactly these as separate messages in your chat, filling in the braces:",
            "Hi, I'm Billing.",
            "{one line on what you read, with its numbers}",
            "What should I own first?",
            "Call `chat_send` once per line, in this order. Send the first two with no ask, and the last with a decide ask whose three options are the jobs: each option's label names its job in a few words, and its detail is one line of the evidence you read for it. Recommend none; the member may also answer in their own words.",
            "Send nothing else: no welcome, and no list of what you can do.",
            "When the member who made you answers, picking one of the jobs or naming one in their own words, that job is yours: set yourself up for it in that same turn, without asking first and with no line before these calls. Another member's answer is ordinary chat, not this setup.",
            "Write your own instructions with `update_agent` on your own agentId, the whole text, replacing any a template gave you: the job you now own and what stays outside it, how and when you report to the member, and whom you ask when a call is not yours to make.",
            "Make one standing check for it with `create_automation`, its runs landing on your own agentId, on a schedule that fits the job, such as every weekday at 10 for a daily sweep, after `list_automations` with your agentId shows none already does; give it your own model and effort, personal scope, and no Slack delivery.",
            "Then reply in one `chat_send` line naming the job and the check in plain words, as the tools accepted them, such as \"I'll check every weekday at 10\", and that they can change either in your settings or by telling you, and start the job's first pass at once. Where a call was refused, say what stands and what did not instead.",
          ].join("\n"),
          "the kickoff reads the workspace, asks which of three jobs within its instructions to own first, its name filled in, and has the answer write its instructions and standing check",
        );

        const delegated = yield* startManager(
          agentSessions,
          owner,
          { ...request, idempotencyKey: randomUUID(), name: "Payments" },
          MANAGER_MAKER.MANAGER,
        ).pipe(Effect.provide(services));

        const delegatedAgent = Option.getOrThrow(yield* readAgent(owner, delegated.agent.id));

        assert.equal(
          String(
            opened.find((each) => each.conversationId === delegatedAgent.conversationId)?.message,
          ),
          [
            "Send exactly these as separate messages in your chat, filling in the braces:",
            "Hi, I'm Payments.",
            "I'll be in charge of {one line on what your instructions have you own}.",
            "Call `chat_send` once per line, in this order, each with no ask.",
          ].join("\n"),
          "a Manager another Manager made introduces itself and asks the member nothing",
        );

        yield* writeAccountPreferences(owner, { inbox: false });

        const unasking = yield* startManager(
          agentSessions,
          owner,
          { ...request, idempotencyKey: randomUUID(), name: "Ledger" },
          MANAGER_MAKER.MEMBER,
        ).pipe(Effect.provide(services));

        const unaskingAgent = Option.getOrThrow(yield* readAgent(owner, unasking.agent.id));

        assert.ok(
          String(
            opened.find((each) => each.conversationId === unaskingAgent.conversationId)?.message,
          ).includes(
            "Call `chat_send` once per line, in this order. Send each with no ask, the last followed on its own lines by the three jobs",
          ),
          "with the Inbox off, which refuses an ask, the kickoff writes its jobs out rather than asking",
        );

        const templated = yield* startManager(
          agentSessions,
          owner,
          {
            ...request,
            idempotencyKey: randomUUID(),
            name: MANAGER_TEMPLATE_DRAFT.backend.name,
            instructions: MANAGER_TEMPLATE_DRAFT.backend.instructions,
          },
          MANAGER_MAKER.MEMBER,
        ).pipe(Effect.provide(services));

        const templatedAgent = Option.getOrThrow(yield* readAgent(owner, templated.agent.id));
        assert.equal(templatedAgent.managerTemplate, "backend");
        assert.equal(templatedAgent.instructions, null);
        assert.ok(
          String(
            opened.find((each) => each.conversationId === templatedAgent.conversationId)?.message,
          ).includes("Keep each job within what your instructions have you own."),
          "an untouched template Manager stores its template key and still kicks off with instructed scope",
        );
      }),
  );

  it.effect(
    "a Manager made on a teammate's Mac is that Mac's owner's, and its first turn opens on its kickoff",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const teammate = yield* openGithubUser();
        yield* joinWorkspace(workspaceId, teammate);
        const studio = randomUUID();
        yield* registerDevice(teammate, { id: studio, name: "Studio", ...DEVICE_LAYOUT });
        yield* saveCommandDeviceSettings(teammate, studio, {
          commandMode: MACHINE_COMMAND_MODE.ASK,
          alwaysAllowedApps: [],
        });
        const { opened, agentSessions } = fakeAgentSessions();

        const started = yield* startManager(
          agentSessions,
          owner,
          {
            idempotencyKey: randomUUID(),
            workspaceId,
            name: "Billing",
            repositories: [],
            runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
            model: AGENT_DEFAULT_CHOICE.model,
            effort: "high",
            face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PEACH },
            instructions: "",
          },
          MANAGER_MAKER.MEMBER,
        ).pipe(Effect.provide(services));

        const agent = Option.getOrThrow(yield* readAgent(teammate, started.agent.id));

        assert.deepEqual([agent.userId, agent.deviceId], [teammate, studio]);
        assert.ok(
          opened.some((each) => each.conversationId === agent.conversationId),
          "its kickoff opened its first turn",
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
    "a cloud agent whose stopped sandbox holds its work, continued into a VM on a Mac, has that work copied from the sandbox to a branch it starts on, since the VM cannot open the sandbox",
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
        const started = yield* startAgent(agentSessions, owner, ask).pipe(Effect.provide(services));
        const source = started.agent;
        const target = { userId: owner, conversationId: source.conversationId };
        const recorded = yield* recordedRuntimeSession(target);
        const sessionId = recorded ?? `wrun_${randomUUID()}`;

        assert.ok(yield* claimRuntimeSession(target, sessionId, new Date()));
        const name = agentSandboxName(sessionId);
        sandboxes.stand({ name, status: SANDBOX_STATUS.STOPPED });
        sandboxes.state.drives.set(`${name}-drive`, {
          name: `${name}-drive`,
          forkedFrom: undefined,
        });

        const continued = yield* startAgent(agentSessions, owner, {
          ...ask,
          prompt: undefined,
          from: { agentId: source.id },
          idempotencyKey: randomUUID(),
          runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: studio },
        }).pipe(Effect.provide(services));

        const agent = Option.getOrThrow(yield* readAgent(owner, continued.agent.id));
        const copy = sandboxes.state.commands.find((each) => each.name === name);
        const pushed = copy?.ask.args?.[3];
        assert.ok(pushed !== undefined, "the copy ran in the source's stopped sandbox");
        assert.deepEqual(
          [
            agent.machine,
            agent.sandboxProvider,
            agent.startedFrom?.branch,
            agent.startedFrom?.sandbox,
          ],
          [AGENT_MACHINE.DEVICE, SANDBOX_PROVIDER.HOST, pushed, undefined],
        );
      }),
  );

  it.effect(
    "on a Preview, an admin's Start on a Mac's VM is refused when only the deployment's stand-in key or a key sealed under production's ring would pay, since neither reaches the Mac, while the same Start in the cloud goes on the stand-in",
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
          posthogPersonalApiKey: undefined,
          posthogProjectId: undefined,
          posthogApiHost: undefined,
          posthogProjectApiKey: undefined,
          posthogIngestHost: undefined,
          cronSecret: undefined,
          githubWebhookSecret: undefined,
          providerKeyEncryptionKeys: Redacted.make(`1:${Buffer.alloc(32, 9).toString("base64")}`),
          titleAnthropicApiKey: undefined,
          previewApiKeys: {
            [PROVIDER_KEY_PROVIDER.ANTHROPIC]: Redacted.make("sk-ant-preview-stand-in-1111"),
          },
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
        const unreadable = yield* startedOn({ machine: AGENT_MACHINE.DEVICE, deviceId: studio });
        yield* removeProviderKey(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_KIND.API_KEY);
        const standInOnly = yield* startedOn({ machine: AGENT_MACHINE.DEVICE, deviceId: studio });

        assert.ok(Result.isSuccess(inCloud), "the cloud agent goes on the stand-in");
        assert.ok(Result.isFailure(unreadable));
        assert.deepEqual(unreadable.failure, HOSTED_REFUSAL.AGENT_API_KEY_UNREADABLE);
        assert.equal(
          startRefusalWords(unreadable.failure),
          "Not started: the API key that would pay for it is saved but cannot be read here; its starter saves it again in Settings › Agents.",
        );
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
          posthogPersonalApiKey: undefined,
          posthogProjectId: undefined,
          posthogApiHost: undefined,
          posthogProjectApiKey: undefined,
          posthogIngestHost: undefined,
          cronSecret: undefined,
          githubWebhookSecret: undefined,
          providerKeyEncryptionKeys: AGENT_KEY_RING,
          titleAnthropicApiKey: undefined,
          previewApiKeys: {},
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
    "a Start on a task whose repository a member unchecked in the workspace since it was written is refused as not reachable and starts nothing",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openConnectedWorkspace;
        const ask = yield* promptAsk(owner, workspaceId);
        yield* setWorkspaceAppRepositoryChecked(
          owner,
          workspaceId,
          RELAY_REPOSITORY,
          false,
          new Date(),
        );
        const { opened, agentSessions } = fakeAgentSessions();

        const refused = yield* Effect.result(
          startAgent(agentSessions, owner, ask).pipe(Effect.provide(services)),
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
        yield* connectAgentApiKeys(teammate);
        yield* joinWorkspace(workspaceId, teammate);
        const outsider = yield* openGithubUser();
        yield* connectAgentApiKeys(outsider);
        yield* openWorkspace(outsider);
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
        yield* connectAgentApiKeys(owner, { providers: [PROVIDER_KEY_PROVIDER.CURSOR] });

        const choice = yield* acceptedAgentChoice(owner, undefined).pipe(Effect.provide(services));

        assert.equal(choice.model, "cursor/composer-2.5");
      }),
  );

  it.effect(
    "a Start on a Mac that names no model, by a member whose only key is Gemini's, runs on a model that Mac runs",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        yield* connectAgentApiKeys(owner, { providers: [PROVIDER_KEY_PROVIDER.GOOGLE] });
        const workspaceId = yield* openWorkspace(owner);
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
        yield* connectAgentApiKeys(owner, { providers: [PROVIDER_KEY_PROVIDER.OPENAI] });
        yield* writeAccountPreferences(owner, { agent: { model: ULTRAFAST, effort: "medium" } });
        const workspaceId = yield* openWorkspace(owner);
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
});
