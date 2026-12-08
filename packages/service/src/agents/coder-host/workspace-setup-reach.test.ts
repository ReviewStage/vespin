import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { readAgent } from "@repo/database/models/agent-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect, Layer, Option, Result } from "effect";
import { HostedEnvironment } from "../../environment.js";
import { RIG_ENVIRONMENT } from "../../testing/runner-rig.js";
import { saveWorkspaceVariables } from "../../workspace-environment/workspace-environment.js";
import { workspaceEnvironmentOf } from "../workspace-environment.js";

const ring = Result.getOrThrow(parseKeyRing(RIG_ENVIRONMENT.providerKeyEncryptionKeys));

const VARIABLE = { name: "REGION", value: "us-east-1" };

const SUITE = Layer.merge(getTestDB(), Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT));

it.layer(SUITE)("a workspace's own environment", (it) => {
  it.effect("reaches a cloud agent and never a host VM agent, even on its sandbox's machine", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      yield* saveWorkspaceVariables(ring, owner, {
        workspaceId,
        secret: false,
        variables: [VARIABLE],
      });

      const cloud = Option.getOrThrow(
        yield* readAgent(owner, yield* openAgentOnOwnTask(owner, workspaceId)),
      );

      const host = { ...cloud, sandboxProvider: SANDBOX_PROVIDER.HOST };

      assert.deepEqual(yield* workspaceEnvironmentOf(cloud, AGENT_MACHINE.VERCEL), {
        [VARIABLE.name]: VARIABLE.value,
      });
      assert.deepEqual(yield* workspaceEnvironmentOf(host, AGENT_MACHINE.VERCEL), {});
    }),
  );
});
