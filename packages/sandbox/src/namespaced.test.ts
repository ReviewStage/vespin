import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { namespacedSandbox } from "./namespaced.js";
import { memorySandbox } from "./testing/memory-sandbox.js";
import { SandboxUnavailable } from "./vocabulary.js";

const LABEL = "agent-workspace-seed-fixture";

const NAMESPACE = "pv000000-";

const previewScope = { namespace: NAMESPACE, holds: (id: string) => id.startsWith(NAMESPACE) };

it.effect("a namespace labels what it creates, and later calls take the provider's id as is", () =>
  Effect.gen(function* () {
    const memory = memorySandbox();
    const namespaced = namespacedSandbox(memory.service, previewScope);

    const created = yield* namespaced.create({
      label: LABEL,
      from: { blank: true },
      tags: {},
      env: {},
    });

    assert.equal(created.name, `${NAMESPACE}${LABEL}`);
    assert.equal((yield* namespaced.get(created.name))?.name, created.name);

    yield* namespaced.delete(created.name);

    assert.deepEqual(memory.state.deleted, [created.name]);
  }),
);

it.effect("a namespace refuses another deployment's sandbox before the provider is asked", () =>
  Effect.gen(function* () {
    const asked: string[] = [];

    const memory = memorySandbox({
      refuse: (_call, name) => {
        asked.push(name);

        return undefined;
      },
    });

    const production = memory.stand({ name: "agent-sandbox-production" });
    const drive = `${production.name}-drive`;
    memory.state.volumes.add(drive);
    const namespaced = namespacedSandbox(memory.service, previewScope);

    const refusals = yield* Effect.all(
      [
        namespaced.get(production.name),
        namespaced.snapshot(production.name),
        namespaced.delete(production.name),
        namespaced.run(production.name, { command: "true", args: [] }),
        namespaced.touch(production.name),
        namespaced.volumeStands(drive),
        namespaced.deleteVolume(drive),
        namespaced.getOrCreate({
          label: LABEL,
          from: { blank: true },
          tags: {},
          env: {},
          volumes: [{ volume: drive, at: "/workspace" }],
        }),
      ].map(Effect.flip),
    );

    assert.deepEqual(
      refusals.map((refusal) => [refusal._tag, "retryable" in refusal && refusal.retryable]),
      Array.from({ length: 8 }, () => ["SandboxUnavailable", false]),
    );
    assert.deepEqual(yield* namespaced.volumeNames, []);
    assert.deepEqual(asked, []);
    assert.deepEqual(memory.state.deletedVolumes, []);
    assert.deepEqual([...memory.state.sandboxes.keys()], [production.name]);
    assert.deepEqual(memory.state.deleted, []);
    assert.deepEqual(memory.state.snapshots, []);
  }),
);

it.effect(
  "a namespace that cannot record what it made deletes it rather than leave it unreachable",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox();
      const standing = memory.stand({ name: `${NAMESPACE}standing` });

      const unrecorded = namespacedSandbox(memory.service, {
        ...previewScope,
        records: {
          holds: () => Effect.succeed(true),
          borrows: () => Effect.succeed(false),
          record: () => Effect.fail(new SandboxUnavailable({ retryable: true })),
          forget: () => Effect.void,
        },
      });

      const failed = [
        yield* Effect.flip(
          unrecorded.create({ label: LABEL, from: { blank: true }, tags: {}, env: {} }),
        ),
        yield* Effect.flip(unrecorded.snapshot(standing.name)),
      ];

      assert.deepEqual(
        failed.map((failure) => failure._tag),
        ["SandboxUnavailable", "SandboxUnavailable"],
      );
      assert.deepEqual(memory.state.deleted, [`${NAMESPACE}${LABEL}`]);
      assert.deepEqual(
        memory.state.snapshots.map((snapshot) => memory.state.goneSnapshots.has(snapshot.id)),
        [true],
      );
    }),
);
