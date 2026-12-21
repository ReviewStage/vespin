import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { user } from "@repo/database/schemas/auth";
import { conversations } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, startTask } from "@repo/database/testing";
import { AGENT_MACHINE, AGENT_PAYER } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { claudeCodeSessions } from "../agents/coder-host/claude-code-sessions.js";
import { cursorSessions } from "../agents/coder-host/cursor-sessions.js";
import { HostedEnvironment } from "../environment.js";
import { LINK_OUTCOME } from "../github/github-installations.js";
import { AGENT_KEY_RING } from "./agent-credentials.js";
import { connectWorkspaceGitHub, type InstallationFixture } from "./github-app-fake.js";

const LOCAL_HARNESS = {
  [CONVERSATION_RUNTIME.CLAUDE_CODE]: {
    model: "anthropic/claude-opus-5.5",
    sessions: claudeCodeSessions,
    device: {},
  },
  [CONVERSATION_RUNTIME.CURSOR]: {
    model: "cursor/composer-2.5",
    sessions: cursorSessions,
    device: { cursorSdk: "/Applications/Vespin.app/Contents/Resources/cursor-sdk/index.js" },
  },
} as const;

type LocalHarness = keyof typeof LOCAL_HARNESS;

export interface LocalAgentOptions {
  readonly installation?: InstallationFixture;
  readonly harness?: LocalHarness;
  readonly hostPredatesOwnSignIn?: boolean;
  readonly keepsIdentity?: boolean;
}

export const openLocalAgent = (options: LocalAgentOptions = {}) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
    const deviceId = randomUUID();
    const harness = LOCAL_HARNESS[options.harness ?? CONVERSATION_RUNTIME.CLAUDE_CODE];
    yield* registerDevice(userId, {
      id: deviceId,
      name: "Studio",
      ...DEVICE_LAYOUT,
      ...harness.device,
      capabilities: [
        ...(options.hostPredatesOwnSignIn === true ? [] : [DEVICE_CAPABILITY.GITHUB_SIGN_IN]),
        ...(options.keepsIdentity === true ? [DEVICE_CAPABILITY.KEEPS_IDENTITY] : []),
      ],
    });
    const { installation } = options;
    const reached = installation?.repositories[0];
    const repository = reached === undefined ? null : `${reached.owner}/${reached.name}`;
    const task = yield* startTask(userId, { name: "Invitations", repository });

    if (installation !== undefined) {
      assert.equal(
        yield* connectWorkspaceGitHub(task.workspaceId, installation),
        LINK_OUTCOME.LINKED,
      );
    }

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: harness.model,
      effort: "high",
      descriptionSnapshot: "# Invitations\n",
      prompt: null,
      repository,
      machine: AGENT_MACHINE.DEVICE,
      deviceId,
      runtime: options.harness ?? CONVERSATION_RUNTIME.CLAUDE_CODE,
      payer: AGENT_PAYER.MAC_SIGN_IN,
    });

    const { agent } = Option.getOrThrow(started);
    const session = `cc-${randomUUID()}`;
    yield* db
      .update(conversations)
      .set({ runtimeSessionId: session })
      .where(eq(conversations.id, agent.conversationId));

    return { userId, deviceId, agent, session };
  });

export const LOCAL_AGENT_ENVIRONMENT = Layer.succeed(HostedEnvironment, {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: AGENT_KEY_RING,
  titleAnthropicApiKey: undefined,
  voiceOpenAiApiKey: undefined,
  suggestionsOpenAiApiKey: undefined,
  previewApiKeys: {},
  onPreview: false,
});
