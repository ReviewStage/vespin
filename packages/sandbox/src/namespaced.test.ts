import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { namespacedSandbox } from "./namespaced.js";
import { memorySandbox } from "./testing/memory-sandbox.js";

const LABEL = "agent-workspace-seed-fixture";

it.effect("a namespace labels what it creates, and later calls take the provider's id as is", () =>
  Effect.gen(function* () {
    const memory = memorySandbox();
    const namespaced = namespacedSandbox(memory.service, "pv000000-");

    const created = yield* namespaced.create({
      label: LABEL,
      from: { blank: true },
      tags: {},
      env: {},
    });

    assert.equal(created.name, `pv000000-${LABEL}`);
    assert.equal((yield* namespaced.get(created.name))?.name, created.name);

    yield* namespaced.delete(created.name);

    assert.deepEqual(memory.state.deleted, [created.name]);
  }),
);
