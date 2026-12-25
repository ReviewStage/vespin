import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect, Layer, Option, Redacted } from "effect";
import { HostedEnvironment } from "../../environment.js";
import { PageLinks } from "../../pages/page-links.js";
import { RIG_ENVIRONMENT, rigKeyRing } from "../../testing/runner-rig.js";
import { saveWorkspaceVariables } from "../../workspace-environment/workspace-environment.js";
import { PREVIEW_ORIGIN_VARIABLE } from "../terminal/preview-relay.js";
import { workspaceEnvironmentOf } from "../workspace-environment.js";

const ring = rigKeyRing();

const VARIABLE = { name: "REGION", value: "us-east-1" };

const PAGE_LINKS = Layer.succeed(PageLinks, {
  sandbox: {
    origin: "https://vespin.page",
    key: Redacted.make("synthetic-page-link-key-for-tests-only-0000"),
    appOrigins: ["https://app.test"],
  },
});

const SUITE = Layer.mergeAll(
  getTestDB(),
  Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
  PAGE_LINKS,
);

it.layer(SUITE)("a workspace's own environment", (it) => {
  it.effect(
    "reaches a host VM agent as it reaches a cloud one, whichever machine the read names, with no preview origin",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* saveWorkspaceVariables(ring, yield* memberDb(owner), {
          workspaceId,
          secret: false,
          variables: [VARIABLE],
        });

        const cloud = Option.getOrThrow(
          yield* readAgent(owner, yield* openAgentOnOwnTask(owner, workspaceId)),
        );

        const host = {
          ...cloud,
          machine: AGENT_MACHINE.DEVICE,
          sandboxProvider: SANDBOX_PROVIDER.HOST,
        };

        assert.deepEqual(
          Object.keys(yield* workspaceEnvironmentOf(cloud, AGENT_MACHINE.VERCEL)).sort(),
          [PREVIEW_ORIGIN_VARIABLE, VARIABLE.name].sort(),
        );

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
