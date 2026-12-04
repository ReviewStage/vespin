import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { namespacedSandbox } from "./namespaced.js";
import { BeforeSandboxDelete, type SandboxService } from "./sandbox.js";
import { memorySandbox } from "./testing/memory-sandbox.js";

const NAME = "agent-workspace-seed-fixture";

it.effect("a delete under a namespace hands its hook the name its owner kept", () =>
  Effect.gen(function* () {
    const beneath: SandboxService = {
      ...memorySandbox().service,
      delete: (name) => Effect.flatMap(BeforeSandboxDelete, (hook) => hook(name)),
    };

    const handed: string[] = [];

    yield* namespacedSandbox(beneath, "pv000000-")
      .delete(NAME)
      .pipe(
        Effect.provideService(BeforeSandboxDelete, (name) => Effect.sync(() => handed.push(name))),
      );

    assert.deepEqual(handed, [NAME]);
  }),
);
