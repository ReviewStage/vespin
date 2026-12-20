import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { organization, user } from "@repo/database/schemas/auth";
import { getTestDB, openTaskAgent, startTask } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option, Redacted, Result } from "effect";
import { expect } from "vitest";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { PageLinks } from "../../pages/page-links.js";
import { AGENT_KEY_RING } from "../../testing/agent-credentials.js";
import { saveWorkspaceVariables } from "../../workspace-environment/workspace-environment.js";
import { workspaceEnvironmentOf } from "../workspace-environment.js";

const NO_KEYS: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: undefined,
  titleAnthropicApiKey: undefined,
  voiceOpenAiApiKey: undefined,
  suggestionsOpenAiApiKey: undefined,
  previewApiKeys: {},
  onPreview: false,
};

const PAGE_LINKS = Layer.succeed(PageLinks, {
  sandbox: {
    origin: "https://vespin.page",
    key: Redacted.make("synthetic-page-link-key-for-tests-only-0000"),
    appOrigins: ["https://app.test"],
  },
});

it.layer(Layer.mergeAll(getTestDB(), Layer.succeed(HostedEnvironment, NO_KEYS), PAGE_LINKS))(
  "a cloud agent's sandbox environment",
  (it) => {
    it.effect("names the origin its shared port is previewed at", () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        const slug = `acme${randomUUID().slice(0, 8)}`;
        const db = yield* Database;
        yield* db
          .insert(user)
          .values({ id: userId, name: "Test User", email: `${userId}@app.test` });
        const task = yield* startTask(userId, { name: "Teammate invitations" });
        yield* db.update(organization).set({ slug }).where(eq(organization.id, task.workspaceId));
        const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
        const agent = Option.getOrThrow(yield* readAgent(userId, agentId));

        const environment = yield* workspaceEnvironmentOf(agent, AGENT_MACHINE.VERCEL);

        assert.equal(
          environment.VESPIN_PREVIEW_ORIGIN,
          `https://${slug}-${task.number}-${agentId.slice(0, 6)}.vespin.page`,
        );
      }),
    );

    it.effect(
      "holds no gateway handoff marker, so a workspace variable can't pose as the service handing a key's gateway",
      () =>
        Effect.gen(function* () {
          const userId = `user-${randomUUID()}`;
          yield* Effect.flatMap(Database, (db) =>
            db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
          );
          const task = yield* startTask(userId, { name: "Teammate invitations" });
          const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
          const agent = Option.getOrThrow(yield* readAgent(userId, agentId));

          yield* saveWorkspaceVariables(Result.getOrThrow(parseKeyRing(AGENT_KEY_RING)), userId, {
            workspaceId: task.workspaceId,
            secret: false,
            variables: [
              { name: "APP_RUNNER_GATEWAY", value: "handed" },
              { name: "OPENAI_BASE_URL", value: "https://elsewhere.example.test/v1" },
            ],
          });

          const environment = yield* workspaceEnvironmentOf(agent, AGENT_MACHINE.VERCEL).pipe(
            Effect.provideService(HostedEnvironment, {
              ...NO_KEYS,
              providerKeyEncryptionKeys: AGENT_KEY_RING,
            }),
          );

          assert.deepEqual(
            Object.keys(environment).filter((name) => name !== "VESPIN_PREVIEW_ORIGIN"),
            ["OPENAI_BASE_URL"],
          );
        }),
    );

    it.effect(
      "names the secret variables it hands, and never a config one, for the runner to take out of every event",
      () =>
        Effect.gen(function* () {
          const userId = `user-${randomUUID()}`;
          yield* Effect.flatMap(Database, (db) =>
            db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
          );
          const task = yield* startTask(userId, { name: "Deploy the site" });
          const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
          const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
          const ring = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

          yield* saveWorkspaceVariables(ring, userId, {
            workspaceId: task.workspaceId,
            secret: true,
            variables: [
              { name: "CLOUDFLARE_API_TOKEN", value: "synthetic-deploy-value-0000" },
              { name: "APP_RUNNER_SECRET_NAMES", value: "NOTHING" },
            ],
          });
          yield* saveWorkspaceVariables(ring, userId, {
            workspaceId: task.workspaceId,
            secret: false,
            variables: [{ name: "DEPLOY_TARGET", value: "production" }],
          });

          const environment = yield* workspaceEnvironmentOf(agent, AGENT_MACHINE.VERCEL).pipe(
            Effect.provideService(HostedEnvironment, {
              ...NO_KEYS,
              providerKeyEncryptionKeys: AGENT_KEY_RING,
            }),
          );

          expect(environment.APP_RUNNER_SECRET_NAMES).toBe("CLOUDFLARE_API_TOKEN");
          expect(environment.DEPLOY_TARGET).toBe("production");
        }),
    );
  },
);
