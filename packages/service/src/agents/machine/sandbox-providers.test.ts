import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { recordHostSandbox } from "@repo/database/models/host-sandboxes";
import { getTestDB, hostSandboxOn, openAccount, openHost } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect } from "effect";
import { providedSandbox } from "./sandbox-providers.js";

const openProviders = Effect.gen(function* () {
  const cloud = memorySandbox();
  const host = memorySandbox();

  const api = providedSandbox(
    { [SANDBOX_PROVIDER.VERCEL]: cloud.service, [SANDBOX_PROVIDER.HOST]: host.service },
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
});
