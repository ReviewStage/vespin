import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { PERMISSION_MODE, RUNNER_ENV, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import {
  type Agent,
  createAgent,
  readAgentRouting,
  recordAgentNativeSession,
  runnerLaunchOf,
  updateAgentPermissionModeCommitted,
} from "@repo/database/models/agent-store";
import {
  type KeyRing,
  parseKeyRing,
  sealProviderKey,
} from "@repo/database/models/provider-key-seal";
import {
  listProviderKeyRows,
  saveProviderKey,
  setProviderKeyStatus,
} from "@repo/database/models/provider-key-store";
import { storeWriter } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { experimentInTestWorkspace, getTestDB, startTask } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { fixtureToken, vercelSandboxOver } from "@repo/sandbox/vercel/testing";
import { EXPERIMENT } from "@repo/settings";
import { TURN_STATUS, type WireRecord } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { and, eq, isNull } from "drizzle-orm";
import { Effect, Layer, Option, Redacted, Result } from "effect";
import { afterEach, vi } from "vitest";
import { sealGeminiPlan } from "../../accounts/gemini-plan-credential.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { GITHUB_APP_WITH_TOKENS } from "../../testing/github-app-fake.js";
import {
  launchRead,
  readGeminiConfig,
  runnerSandboxApi,
  runnerTook,
} from "../../testing/runner-sandbox-fake.js";
import { sandboxMachineLayer } from "../machine/sandbox-machine.js";
import { PLAN_REFUSAL, SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { AgentImage } from "./agent-image.js";
import { geminiSessions } from "./gemini-sessions.js";
import { RUNNER_ENDED, runnerEnded } from "./runner-sessions.js";
import { CODER_TOOL_SET } from "./tool-set.js";

/**
 * A coding agent's sessions on Gemini, against a fake of Vercel Sandbox's
 * REST API over a real store: the launch on the account's Gemini key, held
 * at the firewall on Google's Gemini API behind a placeholder, and its config
 * on `agy`'s own model and mode; `agy`'s session resumed from the sandbox's
 * own disk once it stopped; the launch on the account's Google AI plan, its
 * sign-in written under the agent's home and the key passed over, and a
 * plan refused passed over for the key or refused as signed out; a
 * message to an agent on a plan since found ineligible refused as a launch
 * would be; and nothing launched in a workspace with Gemini off. Synthetic accounts, keys,
 * and sign-ins throughout.
 */

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);
const KEK = `1:${Buffer.alloc(32, 3).toString("base64")}`;
const INSTRUCTIONS = "You are a Vespin coding agent.";
const API_KEY = "gemini_fixture_account_key";

/** A Google AI plan's sign-in as `agy`'s login wrote it, synthetic. */
const PLAN_TOKEN =
  '{"access_token":"ya29.fixture-plan-access","refresh_token":"1//fixture-plan-refresh"}';

const PLAN_AUTH_STATE = '{"authType":"oauth-personal"}';

/** The conversation's open turns settled, as a run's events settle its turn before its runner's END. */
const turnsSettled = (conversationId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .update(turns)
      .set({ status: TURN_STATUS.SETTLED, settledAt: new Date(0) })
      .where(and(eq(turns.conversationId, conversationId), isNull(turns.settledAt))),
  );

/** The credentials an account keeps, saved in this order: its Google AI plan, standing or refused, and its Gemini key. */
interface Credentials {
  readonly plan?: "standing" | "refused";
  readonly key?: boolean;
}

/** `agy`'s id for the conversation, as its runner reports it. */
const AGY_SESSION = "7a8dc184-3080-4a7d-adda-3b6851dc7b50";

const NO_KEYS: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(KEK),
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

function ring(): KeyRing {
  const parsed = parseKeyRing(Redacted.make(KEK));

  if (Result.isFailure(parsed)) return assert.fail("not a ring");

  return parsed.success;
}

/** Everything but the store: Vercel behind one client, the agent's machine, and the image. */
function services(api: ReturnType<typeof runnerSandboxApi>) {
  const http = Layer.provideMerge(vercelSandboxOver(api.respond), fakeHttpClientLayer(api.respond));

  return Layer.mergeAll(
    http,
    sandboxMachineLayer({ run: (effect) => Effect.runPromise(effect) }).pipe(Layer.provide(http)),
    GITHUB_APP_WITH_TOKENS.pipe(Layer.provide(http)),
    Layer.succeed(HostedEnvironment, NO_KEYS),
    Layer.succeed(AgentImage, {
      reference: Effect.succeed("agent-image:fixture"),
      runner: Effect.succeed([]),
    }),
  );
}

/** What the newest policy the sandbox's firewall was sent sets on the host given. */
const rulesOn = (api: ReturnType<typeof runnerSandboxApi>, host: string) => {
  // SAFETY: the fake keeps each network policy as the service sent it, whose rules are listed by host under `allow`.
  const policy = api.policies.at(-1)?.policy as { readonly allow?: WireRecord } | undefined;

  return policy?.allow?.[host];
};

/** An account with the credentials given saved, its Gemini key alone by default, and one Gemini agent in Auto on a task with no repository, in a workspace with Gemini as given. */
const openAgent = (geminiOn: boolean, credentials: Credentials = { key: true }) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );
    const task = yield* startTask(userId, { name: "Teammate invitations" });

    if (geminiOn) yield* experimentInTestWorkspace(userId, EXPERIMENT.GEMINI);

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: "start-key",
      model: "google/gemini-4-neon",
      effort: "xhigh",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      repository: null,
      runtime: CONVERSATION_RUNTIME.GEMINI,
      payer: AGENT_PAYER.API_KEY,
      permissionMode: AGENT_PERMISSION_MODE.AUTO,
    });

    assert.ok(Option.isSome(started));

    if (credentials.plan !== undefined) {
      const sealed = sealGeminiPlan(
        ring(),
        userId,
        { token: PLAN_TOKEN, authState: PLAN_AUTH_STATE },
        "1.5.21",
      );

      yield* saveProviderKey(
        userId,
        PROVIDER_KEY_PROVIDER.GOOGLE,
        PROVIDER_KEY_KIND.GEMINI_PLAN,
        sealed,
        "Google AI",
        null,
        new Date(0),
      );

      if (credentials.plan === "refused") {
        yield* setProviderKeyStatus(
          userId,
          PROVIDER_KEY_PROVIDER.GOOGLE,
          sealed.sealedKey,
          PROVIDER_KEY_STATUS.INVALID,
          new Date(0),
        );
      }
    }

    const owner = {
      userId,
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.API_KEY,
    };

    if (credentials.key === true) {
      yield* saveProviderKey(
        userId,
        owner.provider,
        owner.kind,
        sealProviderKey(ring(), owner, Redacted.make(API_KEY)),
        "gemi…-key",
        null,
        new Date(0),
      );
    }

    return { userId, agent: started.value.agent };
  });

function sessionsFor(userId: string, sequence: { next: number }) {
  return geminiSessions({
    userId,
    eventsUrl: "https://app.test/api/agents/runner-events",
    linesUrl: "https://app.test/api/agents/runner-lines",
    mcpUrl: "https://app.test/api/agents/mcp",
    mcpToolTimeoutSeconds: 800,
    transcriptsUrl: "https://app.test/api/agents/runner-transcripts",
    picturesUrl: "https://app.test/api/agents/runner-pictures",
    tokenUrl: "https://app.test/api/agents/runner-token",
    integrations: () => Effect.succeed([]),
    instructions: () => Effect.succeed(INSTRUCTIONS),
    nextSequence: () => Effect.sync(() => sequence.next),
  });
}

/** A message written as the line awaiting the turn its send queues, as a steer's is (`steer.ts`), and handed on under its line id. */
const writtenLine = (agent: Agent, text: string) =>
  Effect.gen(function* () {
    const clientKey = randomUUID();
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.writeAwaitingLine(
      { userId: agent.userId, conversationId: agent.conversationId },
      { text, clientKey, sender: { kind: MESSAGE_SENDER.APP } },
      Effect.succeed(true),
    );

    return {
      conversationId: agent.conversationId,
      turn: "typed" as const,
      message: text,
      lineId: sentLineId(clientKey),
    };
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

it.layer(SUITE)("a coding agent's sessions on Gemini", (it) => {
  it.effect(
    "an agent on its starter's Gemini key launches with a placeholder as GEMINI_API_KEY, the key swapped in at the firewall on Google's Gemini API, resumes agy's session from the sandbox's own drive, after a stop too",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const { userId, agent } = yield* openAgent(true);
        const api = runnerSandboxApi();
        const sequence = { next: 0 };
        const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));
        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        // The next message, sent once the runner took the first, as the launch that runs it reads it.
        const nextLaunch = Effect.gen(function* () {
          yield* runnerTook(agent.id);
          const launches = api.commands.length;
          const sent = yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Go on."));
          yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
          assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
          assert.equal(api.commands.length, launches + 1);

          return (yield* launchRead(api.commands.at(-1), readGeminiConfig)).config;
        });

        const [first] = api.commands;
        assert.ok(first !== undefined);
        const placeholder = first.env[RUNNER_ENV.GEMINI_API_KEY];
        assert.ok(placeholder !== undefined && placeholder.length > 20);

        assert.deepEqual(rulesOn(api, "generativelanguage.googleapis.com"), [
          {
            match: {
              headers: [{ key: { exact: "x-goog-api-key" }, value: { exact: placeholder } }],
            },
            transform: [{ headers: { "x-goog-api-key": API_KEY } }],
          },
        ]);

        const launched = (yield* launchRead(first, readGeminiConfig)).config;
        assert.equal(launched.harness, RUNNER_HARNESS.GEMINI);
        assert.deepEqual([launched.model, launched.effort], ["gemini-4-neon", "xhigh"]);
        assert.equal(launched.session, undefined);
        assert.equal(launched.permissionMode, PERMISSION_MODE.AUTO);
        assert.equal(launched.instructions, INSTRUCTIONS);
        assert.equal(JSON.stringify([first, api.sandboxes]).includes(API_KEY), false);

        // The events route records agy's session as the runner reports it; a mode changed since relaunches the runner in the sandbox still up, which resumes it.
        assert.equal(yield* recordAgentNativeSession(userId, agent.id, AGY_SESSION), true);
        yield* updateAgentPermissionModeCommitted(userId, agent.id, AGENT_PERMISSION_MODE.ASK);
        const resumed = yield* nextLaunch;
        assert.deepEqual(
          [resumed.session, resumed.permissionMode],
          [AGY_SESSION, PERMISSION_MODE.ASK],
        );

        // A sandbox stopped as its run ends is made again from the image on the drive it kept, which holds agy's sessions, so its own is resumed.
        sequence.next = 12;
        yield* runnerTook(agent.id);
        yield* turnsSettled(agent.conversationId);

        const ended = yield* runnerEnded({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 11,
          launch: yield* runnerLaunchOf(agent.id),
        }).pipe(Effect.provide(services(api)));

        assert.equal(ended, RUNNER_ENDED.LEFT);
        const kept = yield* nextLaunch;
        assert.deepEqual([kept.session, kept.firstSequence], [AGY_SESSION, 12]);

        // A remake on that drive that Vercel answers as gone in passing leaves no sandbox, and the
        // turn's delivery again opens one on the drive it kept, so its own is resumed still.
        sequence.next = 22;
        yield* runnerTook(agent.id);
        yield* turnsSettled(agent.conversationId);
        yield* runnerEnded({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 21,
          launch: yield* runnerLaunchOf(agent.id),
        }).pipe(Effect.provide(services(api)));
        api.failCreate.remaining = 1;
        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "And the emails."));

        const refused = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const remade = (yield* launchRead(api.commands.at(-1), readGeminiConfig)).config;
        assert.ok(Result.isFailure(refused));
        assert.equal(remade.session, AGY_SESSION);
      }),
  );

  it.effect(
    "an agent on its starter's Google AI plan, ahead of the key, launches on agy's sign-in written under the agent's own home, with no key, no swap, and its config on the plan",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const { userId, agent } = yield* openAgent(true, { plan: "standing", key: true });
        const api = runnerSandboxApi();

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const [first] = api.commands;
        assert.ok(first !== undefined);
        assert.equal(first.env[RUNNER_ENV.GEMINI_API_KEY], undefined);
        assert.equal(rulesOn(api, "generativelanguage.googleapis.com"), undefined);
        assert.equal((yield* launchRead(first, readGeminiConfig)).config.plan, true);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.equal(routing.payer, AGENT_PAYER.GEMINI_SUBSCRIPTION);

        // The sign-in goes into the sandbox as files alone, which the agent's user copies under its own home.
        const staged = api.uploads.flatMap((upload) => [...upload.values()]);
        assert.deepEqual(
          [staged.includes(PLAN_TOKEN), staged.includes(PLAN_AUTH_STATE)],
          [true, true],
        );

        const copy = api.runs.find((run) =>
          run.args.includes(".gemini/antigravity-cli/antigravity-oauth-token"),
        );

        assert.ok(copy?.args.includes(".gemini/antigravity-cli/cache/acp-auth-state.json"));
        assert.equal(
          JSON.stringify([api.commands, api.runs, api.policies, api.sandboxes]).includes(
            "fixture-plan",
          ),
          false,
        );
      }),
  );

  it.effect(
    "a plan its sign-in was refused on is passed over for the key, and with no key the agent is refused as signed out and nothing is launched",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());

        const outcomeOf = (credentials: Credentials) =>
          Effect.gen(function* () {
            const { userId, agent } = yield* openAgent(true, credentials);
            const api = runnerSandboxApi();

            const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
              Effect.provide(services(api)),
            );

            const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));

            if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) {
              return [opened.outcome, opened.planRefusal, api.commands.length];
            }

            yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

            return [opened.outcome, api.commands[0]?.env[RUNNER_ENV.GEMINI_API_KEY] !== undefined];
          });

        assert.deepEqual(yield* outcomeOf({ plan: "refused", key: true }), [
          SESSION_SEND_OUTCOME.ACCEPTED,
          true,
        ]);
        assert.deepEqual(yield* outcomeOf({ plan: "refused" }), [
          SESSION_SEND_OUTCOME.FAILED,
          PLAN_REFUSAL.SIGNED_OUT,
          0,
        ]);
      }),
  );

  it.effect(
    "a message to an agent running on its plan is refused as ineligible once a turn found the plan ineligible, as a launch on it would be",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const { userId, agent } = yield* openAgent(true, { plan: "standing" });
        const api = runnerSandboxApi();

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        yield* runnerTook(agent.id);

        const [plan] = yield* listProviderKeyRows(userId, PROVIDER_KEY_KIND.GEMINI_PLAN);
        assert.ok(plan !== undefined);
        yield* setProviderKeyStatus(
          userId,
          PROVIDER_KEY_PROVIDER.GOOGLE,
          plan.sealedKey,
          PROVIDER_KEY_STATUS.INELIGIBLE,
          new Date(0),
        );

        const sent = yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Go on."));

        assert.deepEqual(
          [sent.outcome, sent.outcome === SESSION_SEND_OUTCOME.FAILED && sent.planRefusal],
          [SESSION_SEND_OUTCOME.FAILED, PLAN_REFUSAL.INELIGIBLE],
        );
      }),
  );
});
