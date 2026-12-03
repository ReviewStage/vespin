import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { accountPreference } from "@repo/database/schemas/preferences";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  AGENT_DEFAULT_CHOICE,
  AGENT_FALLBACK_CHOICE,
  MODEL_PROVIDER,
} from "@repo/features/models-wire";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { chiefOfStaffEnsured } from "./chief-of-staff.js";

/**
 * chief-of-staff.test.ts -- a member's Chief of Staff, made as a flow they
 * went through asks, starts on their Default permissions as any agent of
 * theirs does, on a provider a credential of theirs pays for, and with
 * starter instructions naming them.
 * Synthetic accounts.
 */

// Note that making one sends its introduction, which reaches the agent's sandbox and the network, so the test holds both.
const SUITE = Layer.mergeAll(getTestDB(), memorySandbox().layer, noNetwork);

it.layer(SUITE)("a member's Chief of Staff as a join makes it", (it) => {
  it.effect(
    "starts on the member's Default permissions, on a provider a credential of theirs pays for, and with starter instructions naming them",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const ada = `user-${randomUUID()}`;
        yield* db.insert(user).values({ id: ada, name: "Ada", email: `${ada}@app.test` });
        // Their saved default is OpenAI's, which no credential of theirs pays for any more; their Anthropic key does.
        yield* db.insert(accountPreference).values({
          userId: ada,
          agentPermissionMode: AGENT_PERMISSION_MODE.ASK,
          agentModel: AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.OPENAI].model,
          agentEffort: AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.OPENAI].effort,
        });
        yield* connectAgentApiKeys(ada, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });
        const workspaceId = yield* openWorkspace(ada);

        yield* chiefOfStaffEnsured({ userId: ada, workspaceId });

        assert.deepEqual(
          yield* db
            .select({
              model: agentTable.model,
              permissionMode: agentTable.permissionMode,
              instructions: agentTable.instructions,
            })
            .from(agentTable)
            .where(eq(agentTable.userId, ada)),
          [
            {
              model: AGENT_DEFAULT_CHOICE.model,
              permissionMode: AGENT_PERMISSION_MODE.ASK,
              instructions:
                "You're Ada's point person. You set up the team's Managers, hand work to them, and check in on how things are going.",
            },
          ],
        );
      }),
  );
});
