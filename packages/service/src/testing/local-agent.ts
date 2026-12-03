/**
 * local-agent.ts -- a local agent over the test's real store, the sessions of its harness, Claude Code or Cursor, that reach it through its Mac's lines, and one whose runner its Mac took and left warm past its first turn.
 *
 * Synthetic accounts, agents, Macs, and keys throughout.
 */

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

/** The harnesses a local agent runs on here, each with a model it runs and the SDK its Mac registers for it, where it runs one. */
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

/** A harness a local agent runs on here. */
type LocalHarness = keyof typeof LOCAL_HARNESS;

/** How a local agent is opened: in the repository the installation given reaches, on the harness given, on a host as old as asked. */
export interface LocalAgentOptions {
  /** The installation reaching the repository it works in, connected to its task's workspace; none for an agent in no repository. */
  readonly installation?: InstallationFixture;
  /** The harness its conversation runs on, as Start records it, which picks its model and what its Mac registers; Claude Code where none is named. */
  readonly harness?: LocalHarness;
  /** Whether its host is a build from before it works in every repository on its own GitHub sign-in (`DEVICE_CAPABILITY.GITHUB_SIGN_IN`), which every host registers now. */
  readonly hostPredatesOwnSignIn?: boolean;
  /** Whether its host keeps the commit identity its checkout was made with (`DEVICE_CAPABILITY.KEEPS_IDENTITY`), which hosts from before register none of. */
  readonly keepsIdentity?: boolean;
}

/**
 * An account with a Mac that just registered, and an agent pinned to it
 * whose conversation runs in a session: its starter, its Mac, the agent,
 * and the session.
 */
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

/** The deployment's environment a local agent's launch is sealed under, and its saved keys opened with: a key ring, and nothing else. */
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
  previewApiKeys: {},
});
