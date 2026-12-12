import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { markHostSandboxWanted, recordHostSandbox } from "@repo/database/models/host-sandboxes";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { getTestDB, hostSandboxOn, openAccount, openHost } from "@repo/database/testing";
import { SANDBOX_STATUS, SNAPSHOTS_KEPT, type SnapshotsKept } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect } from "effect";
import { expect } from "vitest";
import { hostSandboxOver } from "../../testing/host-sandbox-fake.js";
import { providedSandbox } from "./sandbox-providers.js";

const openProviders = Effect.gen(function* () {
  const cloud = memorySandbox();
  const host = memorySandbox();

  const api = providedSandbox(
    {
      [SANDBOX_PROVIDER.VERCEL]: cloud.service,
      [SANDBOX_PROVIDER.HOST]: hostSandboxOver(host.service),
    },
    yield* Effect.context<DatabaseServices>(),
  );

  return { cloud, host, api };
});

it.layer(getTestDB())("the sandbox providers", (it) => {
  it.effect("send a VM a host holds to the host, even one made after a cloud miss", () =>
    Effect.gen(function* () {
      const { cloud, host, api } = yield* openProviders;
      const onHost = yield* openHost(yield* openAccount);
      const row = hostSandboxOn(onHost, {});

      cloud.stand({ name: "agent-sandbox-cloud" });
      host.stand({ name: row.name });
      const before = yield* api.get(row.name);
      yield* recordHostSandbox(row);

      const after = yield* api.get(row.name);
      const inCloud = yield* api.get("agent-sandbox-cloud");

      assert.equal(before, undefined);
      assert.equal(after?.name, row.name);
      assert.equal(inCloud?.name, "agent-sandbox-cloud");
    }),
  );

  it.effect("wake a stopped VM a host holds on that host when the open names no provider", () =>
    Effect.gen(function* () {
      const { cloud, host, api } = yield* openProviders;
      const onHost = yield* openHost(yield* openAccount);
      const row = hostSandboxOn(onHost, {});

      host.stand({ name: row.name, status: SANDBOX_STATUS.STOPPED });
      yield* recordHostSandbox(row);

      const woken = yield* api.getOrCreate({
        name: row.name,
        from: { image: "agent-image" },
        tags: {},
        env: {},
      });

      assert.equal(woken.status, SANDBOX_STATUS.RUNNING);
      assert.equal(yield* cloud.service.get(row.name), undefined);
    }),
  );

  it.effect("send a name back to the cloud once its host VM is deleted", () =>
    Effect.gen(function* () {
      const { cloud, host, api } = yield* openProviders;
      const onHost = yield* openHost(yield* openAccount);
      const row = hostSandboxOn(onHost, {});

      host.stand({ name: row.name });
      yield* recordHostSandbox(row);
      yield* api.get(row.name);
      yield* api.delete(row.name);
      yield* markHostSandboxWanted(row.name, HOST_SANDBOX_STATE.DELETED);
      cloud.stand({ name: row.name, tags: { on: "cloud" } });

      const after = yield* api.get(row.name);

      assert.deepEqual(after?.tags, { on: "cloud" });
    }),
  );

  it.effect("forward snapshot keeping on a cloud sandbox delete", () =>
    Effect.gen(function* () {
      const cloud = memorySandbox();
      const host = memorySandbox();

      const deletes: Array<{ readonly name: string; readonly keeping: SnapshotsKept | undefined }> =
        [];

      const api = providedSandbox(
        {
          [SANDBOX_PROVIDER.VERCEL]: {
            ...cloud.service,
            delete: (name, keeping) =>
              Effect.tap(cloud.service.delete(name, keeping), () =>
                Effect.sync(() => {
                  deletes.push({ name, keeping });
                }),
              ),
          },
          [SANDBOX_PROVIDER.HOST]: hostSandboxOver(host.service),
        },
        yield* Effect.context<DatabaseServices>(),
      );

      cloud.stand({ name: "agent-sandbox-kept" });
      cloud.stand({ name: "agent-sandbox-dropped" });
      yield* api.delete("agent-sandbox-kept", SNAPSHOTS_KEPT);
      yield* api.delete("agent-sandbox-dropped");

      expect(deletes).toEqual([
        { name: "agent-sandbox-kept", keeping: SNAPSHOTS_KEPT },
        { name: "agent-sandbox-dropped", keeping: undefined },
      ]);
    }),
  );
});
