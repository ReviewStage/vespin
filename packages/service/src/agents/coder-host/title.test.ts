import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent, readAgent } from "@repo/database/models/agent-store";
import {
  type Automation,
  createAutomation,
  recordAutomationRun,
} from "@repo/database/models/automation-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask, updateTask } from "@repo/database/testing";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { AGENT_DEFAULT_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { MESSAGE_ROLE } from "@repo/wire";
import { MockLanguageModelV4 } from "ai/test";
import { eq, sql } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Result } from "effect";
import { expect } from "vitest";
import { executeAutomationRun } from "../../automations/automation-runs.js";
import { recordingProductAnalytics } from "../../events/server-events.js";
import { modelCatalogOf, type OfferedModel } from "../../providers/model-catalog.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { text, transcriptRow } from "../../testing/agents-app-support.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
  openGithubUser,
} from "../../testing/github-app-fake.js";
import { openedOnBoot } from "../../testing/native-harness-fake.js";
import {
  type AgentSessions,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { titleAgent } from "./title.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const RELAY = { owner: "Acme", name: "Relay" } as const;

const INSTALLATIONS: readonly InstallationFixture[] = Array.from({ length: 10 }, (_, index) => ({
  id: 8_000 + index,
  login: RELAY.owner,
  accountId: 80_000 + index,
  repositories: [RELAY],
}));

let installationsConnected = 0;
const SOL = "openai/gpt-6.1-sol";

const CATALOG: readonly OfferedModel[] = [
  {
    id: AGENT_DEFAULT_CHOICE.model,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
  },
  { id: SOL, name: "GPT-6.1 Sol", provider: MODEL_PROVIDER.OPENAI, efforts: ["low", "high"] },
];

const SERVICES = Layer.mergeAll(
  githubReaching(INSTALLATIONS).layer,
  modelCatalogOf(CATALOG),
  recordingProductAnalytics().layer,
);

const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

const TEMPLATE_PROMPT = [
  "Run the bug-fix workflow for ticket ENG-NNNN.",
  "Follow every step in the runbook before opening a PR for ENG-NNNN.",
  "Details: ".padEnd(2_400, "x"),
].join("\n\n");

const WEBHOOK_PAYLOAD = JSON.stringify({
  ticket: "ENG-1492",
  title: "Save button crashes when description is empty",
  severity: "high",
});

function fakeSessionsFor() {
  const sessions = (): AgentSessions =>
    openedOnBoot({
      open: () =>
        Effect.succeed({
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId: `wrun_${randomUUID()}`,
        }),
      send: (sessionId) =>
        Effect.succeed({
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          deliveryId: randomUUID(),
        }),
      cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
      reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
    });

  return () => Effect.succeed(sessions());
}

interface CapturedCall {
  readonly system: string;
  readonly prompt: string;
  readonly providerOptions: unknown;
}

function scriptedTitleModel(reply: string | Error) {
  const calls: CapturedCall[] = [];

  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const system = options.prompt
        .filter((message) => message.role === "system")
        .map((message) => message.content)
        .join("\n");

      const prompt = options.prompt
        .filter((message) => message.role === "user")
        .flatMap((message) =>
          message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])),
        )
        .join("\n");

      calls.push({ system, prompt, providerOptions: options.providerOptions });

      if (reply instanceof Error) throw reply;

      return {
        content: [{ type: "text" as const, text: reply }],
        finishReason: { unified: "stop" as const, raw: "end_turn" },
        usage: USAGE,
        warnings: [],
      };
    },
  });

  return { model, calls };
}

function defined<Value>(value: Value | null | undefined): Value {
  expect(value).not.toBeNull();
  expect(value).toBeDefined();

  if (value == null) throw new Error("expected a value");

  return value;
}

const openWebhookAutomation = (prompt = TEMPLATE_PROMPT) =>
  Effect.gen(function* () {
    const owner = yield* openGithubUser();

    const task = yield* startTask(owner, {
      name: "Workspace seed",
      repository: `${RELAY.owner}/${RELAY.name}`,
    });

    yield* connectAgentApiKeys(owner);

    const installation = defined(INSTALLATIONS[installationsConnected++]);
    yield* connectWorkspaceGitHub(task.workspaceId, installation);
    const now = yield* Clock.currentTimeMillis;

    const made = yield* createAutomation(yield* memberDb(owner), {
      organizationId: task.workspaceId,
      repositories: [defined(task.repository)],
      name: "Bugfix trigger",
      trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
      action: {
        kind: AUTOMATION_ACTION.AGENT,
        prompt,
        choice: { model: SOL, effort: "low" },
      },
      guards: AUTOMATION_DEFAULT_GUARDS,
      nextRunAt: new Date(now - 60_000),
      webhookSecretHash: null,
      archiveSuccessful: false,
    });

    return { owner, automation: Option.getOrThrow(made), workspaceId: task.workspaceId };
  });

const startWebhookRun = (automation: Automation, payload: string, firedAt: Date) =>
  Effect.gen(function* () {
    const run = Option.getOrThrow(
      yield* recordAutomationRun(automation, {
        dedupeKey: randomUUID(),
        firing: { kind: AUTOMATION_FIRING.WEBHOOK, bytes: Buffer.byteLength(payload) },
        payload,
        firedAt,
      }),
    );

    const outcome = yield* executeAutomationRun(fakeSessionsFor(), run).pipe(
      Effect.provide(SERVICES),
    );

    expect(outcome?.status).toBe(AUTOMATION_RUN_STATUS.STARTED);

    return outcome?.status === AUTOMATION_RUN_STATUS.STARTED ? outcome.agentId : "";
  });

it.layer(SUITE)("titleAgent for automation runs", (it) => {
  it.effect(
    "hands the webhook trigger payload ahead of long reusable instructions and updates the auto-created task title",
    () =>
      Effect.gen(function* () {
        const { owner, automation } = yield* openWebhookAutomation();
        const firedAt = new Date("2026-12-11T20:34:00Z");
        const agentId = yield* startWebhookRun(automation, WEBHOOK_PAYLOAD, firedAt);
        const agent = Option.getOrThrow(yield* readAgent(owner, agentId));
        const taskId = defined(agent.taskId);

        const before = Option.getOrThrow(yield* readTaskHeader(yield* memberDb(owner), taskId));
        expect(before.name).toBe("Bugfix trigger · Dec 11, 20:34 UTC");

        const { model, calls } = scriptedTitleModel("Fix ENG-1492 save crash");
        yield* titleAgent(model, { userId: owner, conversationId: agent.conversationId }, agent);

        expect(calls).toHaveLength(1);
        const sent = defined(calls[0]);
        expect(sent.prompt).toContain("ENG-1492");
        expect(sent.prompt).toContain("Save button crashes when description is empty");
        expect(sent.prompt.indexOf("ENG-1492")).toBeLessThan(sent.prompt.indexOf("ENG-NNNN"));
        expect(sent.prompt).toContain("Trigger payload:");
        expect(sent.prompt).toContain("Automation instructions:");
        expect(sent.system).toContain("Trigger payload");
        expect(sent.providerOptions).toEqual({ openai: { reasoningEffort: "none" } });

        const titledAgent = Option.getOrThrow(yield* readAgent(owner, agentId));
        const titledTask = Option.getOrThrow(yield* readTaskHeader(yield* memberDb(owner), taskId));
        expect(titledAgent.title).toBe("Fix ENG-1492 save crash");
        expect(titledTask.name).toBe("Fix ENG-1492 save crash");
      }),
  );

  it.effect(
    "keeps the deterministic fallback task title when titling fails and preserves user-edited or non-auto-created task titles",
    () =>
      Effect.gen(function* () {
        const { owner, automation } = yield* openWebhookAutomation();
        const firedAt = new Date("2026-12-11T20:34:00Z");

        const failedAgentId = yield* startWebhookRun(automation, WEBHOOK_PAYLOAD, firedAt);
        const failedAgent = Option.getOrThrow(yield* readAgent(owner, failedAgentId));
        const failingModel = scriptedTitleModel(new Error("model unavailable"));
        yield* titleAgent(
          failingModel.model,
          { userId: owner, conversationId: failedAgent.conversationId },
          failedAgent,
        );

        const fallbackTask = Option.getOrThrow(
          yield* readTaskHeader(yield* memberDb(owner), defined(failedAgent.taskId)),
        );

        expect(fallbackTask.name).toBe("Bugfix trigger · Dec 11, 20:34 UTC");

        const editedAgentId = yield* startWebhookRun(automation, WEBHOOK_PAYLOAD, firedAt);
        const editedAgent = Option.getOrThrow(yield* readAgent(owner, editedAgentId));
        const editedTaskId = defined(editedAgent.taskId);
        yield* updateTask(owner, editedTaskId, { name: "Custom triage title" });
        const succeedingModel = scriptedTitleModel("Fix ENG-1492 save crash");
        yield* titleAgent(
          succeedingModel.model,
          { userId: owner, conversationId: editedAgent.conversationId },
          editedAgent,
        );

        expect(Option.getOrThrow(yield* readAgent(owner, editedAgentId)).title).toBe(
          "Fix ENG-1492 save crash",
        );
        expect(
          Option.getOrThrow(yield* readTaskHeader(yield* memberDb(owner), editedTaskId)).name,
        ).toBe("Custom triage title");

        const manualTask = yield* startTask(owner, {
          name: "Bugfix trigger · Dec 11, 20:34 UTC",
          repository: `${RELAY.owner}/${RELAY.name}`,
        });

        const created = Option.getOrThrow(
          yield* createAgent(owner, {
            taskId: manualTask.id,
            idempotencyKey: randomUUID(),
            model: SOL,
            effort: "low",
            repository: `${RELAY.owner}/${RELAY.name}`,
            githubAccess: GITHUB_ACCESS.APP,
            descriptionSnapshot: "# Manual task\n",
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            automationOrigin: {
              name: "Bugfix trigger",
              firing: { kind: AUTOMATION_FIRING.WEBHOOK, bytes: WEBHOOK_PAYLOAD.length },
              prompt: TEMPLATE_PROMPT,
              body: WEBHOOK_PAYLOAD,
            },
          }),
        ).agent;

        yield* titleAgent(
          succeedingModel.model,
          { userId: owner, conversationId: created.conversationId },
          created,
        );

        expect(Option.getOrThrow(yield* readAgent(owner, created.id)).title).toBe(
          "Fix ENG-1492 save crash",
        );
        expect(
          Option.getOrThrow(yield* readTaskHeader(yield* memberDb(owner), manualTask.id)).name,
        ).toBe("Bugfix trigger · Dec 11, 20:34 UTC");
      }),
  );

  it.effect("writes no title from a conversation whose stored message does not read", () =>
    Effect.gen(function* () {
      const { owner, automation } = yield* openWebhookAutomation();
      const firedAt = new Date("2026-12-11T20:34:00Z");
      const agentId = yield* startWebhookRun(automation, WEBHOOK_PAYLOAD, firedAt);
      const agent = Option.getOrThrow(yield* readAgent(owner, agentId));
      yield* transcriptRow(agent, 1_000, MESSAGE_ROLE.ASSISTANT, [text("Done.")]);
      const db = yield* Database;
      yield* db
        .update(messages)
        .set({ parts: sql`'[{"type":"text"}]'::jsonb` })
        .where(eq(messages.conversationId, agent.conversationId));

      const { model } = scriptedTitleModel("Fix ENG-1492 save crash");

      const titled = yield* Effect.result(
        titleAgent(model, { userId: owner, conversationId: agent.conversationId }, agent),
      );

      expect(Result.isFailure(titled) ? titled.failure._tag : undefined).toBe("MessagesUnreadable");
      expect(Option.getOrThrow(yield* readAgent(owner, agentId)).title).toBeNull();
    }),
  );

  it.effect(
    "strips a commit-style prefix from a generated title and from a first-words title of at most four words, keeping a plain word before a colon and a brand's casing",
    () =>
      Effect.gen(function* () {
        const { owner, automation } = yield* openWebhookAutomation(
          "fix(panel): mail unread dots vanish after a reload",
        );

        const firedAt = new Date("2026-12-11T20:34:00Z");

        const generatedId = yield* startWebhookRun(automation, WEBHOOK_PAYLOAD, firedAt);
        const generated = Option.getOrThrow(yield* readAgent(owner, generatedId));
        const commitStyle = scriptedTitleModel("feat(panel): mail unread dots");
        yield* titleAgent(
          commitStyle.model,
          { userId: owner, conversationId: generated.conversationId },
          generated,
        );

        expect(Option.getOrThrow(yield* readAgent(owner, generatedId)).title).toBe(
          "Mail unread dots",
        );
        expect(
          Option.getOrThrow(
            yield* readTaskHeader(yield* memberDb(owner), defined(generated.taskId)),
          ).name,
        ).toBe("Mail unread dots");

        for (const kept of ["macOS crash on wake", "Build: notes app"]) {
          const keptId = yield* startWebhookRun(automation, WEBHOOK_PAYLOAD, firedAt);
          const keptAgent = Option.getOrThrow(yield* readAgent(owner, keptId));
          yield* titleAgent(
            scriptedTitleModel(kept).model,
            { userId: owner, conversationId: keptAgent.conversationId },
            keptAgent,
          );

          expect(Option.getOrThrow(yield* readAgent(owner, keptId)).title).toBe(kept);
        }

        const fallbackId = yield* startWebhookRun(automation, WEBHOOK_PAYLOAD, firedAt);
        const fallback = Option.getOrThrow(yield* readAgent(owner, fallbackId));
        yield* titleAgent(
          undefined,
          { userId: owner, conversationId: fallback.conversationId },
          fallback,
        );

        expect(Option.getOrThrow(yield* readAgent(owner, fallbackId)).title).toBe(
          "Mail unread dots vanish",
        );
      }),
  );

  it.effect(
    "names an auto-created GitHub PR automation task from its subject title instead of a raw UTC timestamp",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();

        const seed = yield* startTask(owner, {
          name: "PR seed",
          repository: `${RELAY.owner}/${RELAY.name}`,
        });

        yield* connectAgentApiKeys(owner);

        const installation = defined(INSTALLATIONS[installationsConnected++]);
        yield* connectWorkspaceGitHub(seed.workspaceId, installation);
        const now = yield* Clock.currentTimeMillis;

        const automation = Option.getOrThrow(
          yield* createAutomation(yield* memberDb(owner), {
            organizationId: seed.workspaceId,
            repositories: [defined(seed.repository)],
            name: "PR reviewer",
            trigger: {
              kind: AUTOMATION_TRIGGER.GITHUB,
              event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
            },
            action: {
              kind: AUTOMATION_ACTION.AGENT,
              prompt: "Review the pull request.",
              choice: { model: SOL, effort: "low" },
            },
            guards: AUTOMATION_DEFAULT_GUARDS,
            nextRunAt: new Date(now - 60_000),
            webhookSecretHash: null,
            archiveSuccessful: false,
          }),
        );

        const run = Option.getOrThrow(
          yield* recordAutomationRun(automation, {
            dedupeKey: randomUUID(),
            firing: {
              kind: AUTOMATION_FIRING.GITHUB,
              event: GITHUB_TRIGGER_EVENT.PULL_REQUEST_OPENED,
              repository: `${RELAY.owner}/${RELAY.name}`,
              number: 42,
              title: "Fix webhook titling",
            },
            firedAt: new Date("2026-12-11T20:34:00Z"),
          }),
        );

        const outcome = yield* executeAutomationRun(fakeSessionsFor(), run).pipe(
          Effect.provide(SERVICES),
        );

        expect(outcome?.status).toBe(AUTOMATION_RUN_STATUS.STARTED);
        const agentId = outcome?.status === AUTOMATION_RUN_STATUS.STARTED ? outcome.agentId : "";
        const agent = Option.getOrThrow(yield* readAgent(owner, agentId));

        const runTask = Option.getOrThrow(
          yield* readTaskHeader(yield* memberDb(owner), defined(agent.taskId)),
        );

        expect(agent.title).toBe("#42 Fix webhook titling");
        expect(runTask.name).toBe("#42 Fix webhook titling");
      }),
  );
});
