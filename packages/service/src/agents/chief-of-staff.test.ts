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
import { eq } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { NO_GITHUB } from "../testing/github-app-fake.js";
import { recordingHarness } from "../testing/native-harness-fake.js";
import { chiefOfStaffEnsured, chiefsOfStaffEnsured } from "./chief-of-staff.js";

/**
 * chief-of-staff.test.ts -- a member's Chief of Staff, made once their
 * setup is behind them and introduced as it is made, starts on their
 * Default permissions as any agent of theirs does, on a provider a
 * credential of theirs pays for, and with starter instructions naming
 * them. Synthetic accounts.
 */

const HARNESS = recordingHarness();

/** What a make reaches beside the store and its agent sessions: no GitHub, and the catalog. */
const WITHOUT_SESSIONS = Layer.mergeAll(
  getTestDB(),
  memorySandbox().layer,
  NO_GITHUB,
  modelCatalogOf([
    {
      id: AGENT_DEFAULT_CHOICE.model,
      name: "Claude Opus 5.5",
      provider: MODEL_PROVIDER.ANTHROPIC,
      efforts: ["low", "medium", "high", "max"],
    },
  ]),
);

/** The same, with the harness standing in for the agent sessions an introduction opens. */
const SUITE = Layer.merge(WITHOUT_SESSIONS, HARNESS.layer);

/** A new account holding an Anthropic key, as setup's agent step leaves one. */
const openMember = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Ada", email: `${id}@app.test` });
  yield* connectAgentApiKeys(id, { providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC] });

  return id;
});

/** The member's own agents' models. */
const modelsOf = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    return yield* db
      .select({ model: agentTable.model })
      .from(agentTable)
      .where(eq(agentTable.userId, userId));
  });

it.layer(SUITE)("a member's Chief of Staff", (it) => {
  it.effect("is made only once setup is behind them, and introduced as it is made", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const ada = yield* openMember;
      const workspaceId = yield* openWorkspace(ada);

      yield* chiefOfStaffEnsured({ userId: ada, workspaceId });
      assert.deepEqual(yield* modelsOf(ada), [], "none is made during setup");

      yield* db.insert(accountPreference).values({ userId: ada, setupFinished: true });
      yield* chiefOfStaffEnsured({ userId: ada, workspaceId });
      yield* chiefOfStaffEnsured({ userId: ada, workspaceId });

      assert.deepEqual(yield* modelsOf(ada), [{ model: AGENT_DEFAULT_CHOICE.model }]);
      assert.deepEqual(
        HARNESS.heard.filter((heard) => heard.account === ada).map((heard) => heard.call),
        ["open"],
        "its introduction opens its first turn, once",
      );
    }),
  );

  it.effect(
    "starts on the member's Default permissions, on a provider a credential of theirs pays for, and with starter instructions naming them",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const ada = yield* openMember;
        // Their saved default is OpenAI's, which no credential of theirs pays for any more; their Anthropic key does.
        yield* db.insert(accountPreference).values({
          userId: ada,
          setupFinished: true,
          agentPermissionMode: AGENT_PERMISSION_MODE.ASK,
          agentModel: AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.OPENAI].model,
          agentEffort: AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.OPENAI].effort,
        });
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

it.layer(WITHOUT_SESSIONS)(
  "a member's Chiefs of Staff, asked where no agent sessions stand",
  (it) => {
    it.effect(
      "are made only where they can be introduced, as an ask over the live socket cannot",
      () =>
        Effect.gen(function* () {
          const db = yield* Database;
          const ada = yield* openMember;
          yield* openWorkspace(ada);
          yield* db.insert(accountPreference).values({ userId: ada, setupFinished: true });

          yield* chiefsOfStaffEnsured(ada);
          assert.deepEqual(
            yield* modelsOf(ada),
            [],
            "none is made where it could not be introduced",
          );

          yield* chiefsOfStaffEnsured(ada).pipe(Effect.provide(HARNESS.layer));
          assert.deepEqual(yield* modelsOf(ada), [{ model: AGENT_DEFAULT_CHOICE.model }]);
        }),
    );
  },
);
