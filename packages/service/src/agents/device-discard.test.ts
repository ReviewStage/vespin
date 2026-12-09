import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { archiveAgent } from "@repo/database/models/agent-store";
import { recordHostSandbox } from "@repo/database/models/host-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import {
  getTestDB,
  hostSandboxOn,
  openAccount,
  openAgentOnOwnTask,
  openHost,
} from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { Sandbox } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { hostVmsDeletedOrLogged } from "./device-discard.js";
import { providedSandbox } from "./machine/sandbox-providers.js";

const hostVmAgent = (host: { userId: string; deviceId: string; organizationId: string }) =>
  Effect.gen(function* () {
    const agentId = yield* openAgentOnOwnTask(host.userId, host.organizationId);
    yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({
          machine: AGENT_MACHINE.DEVICE,
          deviceId: host.deviceId,
          sandboxProvider: SANDBOX_PROVIDER.HOST,
        })
        .where(eq(agentTable.id, agentId)),
    );
    const row = hostSandboxOn(host, { agentId });
    yield* recordHostSandbox(row);

    return { id: agentId, userId: host.userId, vm: row.name };
  });

it.layer(getTestDB())("an archived agent's host VMs", (it) => {
  it.effect("are deleted once it is archived, and left while it stands", () =>
    Effect.gen(function* () {
      const cloud = memorySandbox();
      const onHost = memorySandbox();

      const sandbox = providedSandbox(
        { [SANDBOX_PROVIDER.VERCEL]: cloud.service, [SANDBOX_PROVIDER.HOST]: onHost.service },
        yield* Effect.context<DatabaseServices>(),
      );

      const userId = yield* openAccount;
      const archived = yield* hostVmAgent(yield* openHost(userId));
      const standing = yield* hostVmAgent(yield* openHost(userId));

      for (const { vm } of [archived, standing])
        onHost.state.drives.set(vm, { name: vm, forkedFrom: undefined });
      yield* archiveAgent(userId, archived.id, true);

      yield* Effect.forEach([archived, standing], hostVmsDeletedOrLogged).pipe(
        Effect.provideService(Sandbox, sandbox),
      );

      assert.deepEqual(onHost.state.deletedDrives, [archived.vm]);
      assert.deepEqual(cloud.state.deletedDrives, []);
    }),
  );
});
