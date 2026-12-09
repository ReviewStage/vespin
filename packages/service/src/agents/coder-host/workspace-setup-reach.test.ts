import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { readAgent } from "@repo/database/models/agent-store";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect, Layer, Option } from "effect";
import { HostedEnvironment } from "../../environment.js";
import { RIG_ENVIRONMENT, rigKeyRing } from "../../testing/runner-rig.js";
import { saveWorkspaceVariables } from "../../workspace-environment/workspace-environment.js";
import { workspaceEnvironmentOf } from "../workspace-environment.js";

const ring = rigKeyRing();

const VARIABLE = { name: "REGION", value: "us-east-1" };

const SUITE = Layer.merge(getTestDB(), Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT));

it.layer(SUITE)("a workspace's own environment", (it) => {
  it.effect(
    "reaches a host VM agent as it reaches a cloud one, whichever machine the read names",
    () =>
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

        for (const machine of [AGENT_MACHINE.VERCEL, AGENT_MACHINE.DEVICE]) {
          assert.deepEqual(yield* workspaceEnvironmentOf(host, machine), {
            [VARIABLE.name]: VARIABLE.value,
          });
        }

        assert.deepEqual(
          yield* workspaceEnvironmentOf({ ...cloud, sandboxProvider: null }, AGENT_MACHINE.DEVICE),
          {},
          "a folder agent on a Mac takes none",
        );
      }),
  );
});
