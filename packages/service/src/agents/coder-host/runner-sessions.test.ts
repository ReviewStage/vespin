import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { organization, user } from "@repo/database/schemas/auth";
import { getTestDB, openTaskAgent, startTask } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option, Redacted } from "effect";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { PageLinks } from "../../pages/page-links.js";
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
  previewApiKeys: {},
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
  },
);
