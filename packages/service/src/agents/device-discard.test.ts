import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { archiveAgent } from "@repo/database/models/agent-store";
import { recordHostSandbox } from "@repo/database/models/host-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import {
  getTestDB,
  hostSandboxOn,
  openAccount,
  openAgentOnOwnTask,
  openHost,
} from "@repo/database/testing";
import { AGENT_ARCHIVER, AGENT_MACHINE } from "@repo/features/agent-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { SANDBOX_CALL, Sandbox, SandboxUnavailable } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { beforeAccountDeletion } from "../accounts/account-deletion.js";
import { keptAfterResponse } from "../http/after-response.js";
import { accountDeletionTestServices } from "../testing/account-deletion-services.js";
import { archivedWithDoneTask } from "./agent-change.js";
import { hostVmsDeletedOrLogged } from "./device-discard.js";
import { providedSandbox } from "./machine/sandbox-providers.js";

const hostVmAgent = (host: { userId: string; deviceId: string; organizationId: string }, vms = 1) =>
  Effect.gen(function* () {
    const agentId = yield* openAgentOnOwnTask(host.userId, host.organizationId);

    const [row] = yield* Database.use((db) =>
      db
        .update(agentTable)
        .set({
          machine: AGENT_MACHINE.DEVICE,
          deviceId: host.deviceId,
          sandboxProvider: SANDBOX_PROVIDER.HOST,
        })
        .where(eq(agentTable.id, agentId))
        .returning({ taskId: agentTable.taskId }),
    );

    if (row?.taskId == null) return yield* Effect.die("the agent just written has no task");
    const names: string[] = [];

    for (let made = 0; made < vms; made++) {
      const vm = hostSandboxOn(host, { agentId });
      yield* recordHostSandbox(vm);
      names.push(vm.name);
    }

    return {
      id: agentId,
      userId: host.userId,
      taskId: row.taskId,
      vms: names,
    };
  });

const hostAndCloud = (onHost: ReturnType<typeof memorySandbox>) =>
  Effect.gen(function* () {
    const cloud = memorySandbox();

    const sandbox = providedSandbox(
      { [SANDBOX_PROVIDER.VERCEL]: cloud.service, [SANDBOX_PROVIDER.HOST]: onHost.service },
      yield* Effect.context<DatabaseServices>(),
    );

    return { cloud, sandbox };
  });

const standingOn = (onHost: ReturnType<typeof memorySandbox>, vms: readonly string[]) => {
  for (const vm of vms) onHost.state.drives.set(vm, { name: vm, forkedFrom: undefined });
};

it.layer(getTestDB())("an archived agent's host VMs", (it) => {
  it.effect("are deleted once it is archived, and left while it stands", () =>
    Effect.gen(function* () {
      const onHost = memorySandbox();
      const { cloud, sandbox } = yield* hostAndCloud(onHost);
      const userId = yield* openAccount;
      const archived = yield* hostVmAgent(yield* openHost(userId));
      const standing = yield* hostVmAgent(yield* openHost(userId));

      standingOn(onHost, [...archived.vms, ...standing.vms]);
      yield* archiveAgent(userId, archived.id, true);

      yield* Effect.forEach([archived, standing], hostVmsDeletedOrLogged).pipe(
        Effect.provideService(Sandbox, sandbox),
      );

      assert.deepEqual(onHost.state.deletedDrives, archived.vms);
      assert.deepEqual(cloud.state.deletedDrives, []);
    }),
  );

  it.effect("are each asked to go, though the first one's delete fails", () =>
    Effect.gen(function* () {
      let refused: string | undefined;

      const onHost = memorySandbox({
        fail: (call, name) => {
          if (call !== SANDBOX_CALL.DRIVE || refused !== undefined) return undefined;
          refused = name;

          return new SandboxUnavailable({ call });
        },
      });

      const { sandbox } = yield* hostAndCloud(onHost);
      const userId = yield* openAccount;
      const archived = yield* hostVmAgent(yield* openHost(userId), 2);

      standingOn(onHost, archived.vms);
      yield* archiveAgent(userId, archived.id, true);
      yield* hostVmsDeletedOrLogged(archived).pipe(Effect.provideService(Sandbox, sandbox));

      assert.deepEqual(
        onHost.state.deletedDrives,
        archived.vms.filter((vm) => vm !== refused),
      );
    }),
  );

  it.effect(
    "are deleted after the answer when a done task archives it, never while the settling request waits on the Mac",
    () =>
      Effect.gen(function* () {
        const onHost = memorySandbox();
        const { sandbox } = yield* hostAndCloud(onHost);
        const userId = yield* openAccount;
        const ofTask = yield* hostVmAgent(yield* openHost(userId));

        standingOn(onHost, ofTask.vms);

        yield* Database.use((db) =>
          db
            .update(task)
            .set({ status: TASK_STATUS.DONE, doneBy: { by: AGENT_ARCHIVER.MEMBER, userId } })
            .where(eq(task.id, ofTask.taskId)),
        );

        const after = keptAfterResponse();

        yield* archivedWithDoneTask(userId, ofTask.taskId, ofTask.id).pipe(
          Effect.provideService(Sandbox, sandbox),
          Effect.provide(after.layer),
        );

        assert.deepEqual(onHost.state.deletedDrives, []);

        yield* after.run;

        assert.deepEqual(onHost.state.deletedDrives, ofTask.vms);
      }),
  );

  it.effect("are deleted with their account before its rows go, and another account's stay", () =>
    Effect.gen(function* () {
      const onHost = memorySandbox();
      const { cloud, sandbox } = yield* hostAndCloud(onHost);
      const leaving = yield* openAccount;
      const staying = yield* openAccount;
      const left = yield* hostVmAgent(yield* openHost(leaving), 2);
      const kept = yield* hostVmAgent(yield* openHost(staying));

      standingOn(onHost, [...left.vms, ...kept.vms]);

      yield* beforeAccountDeletion(leaving).pipe(
        Effect.provideService(Sandbox, sandbox),
        Effect.provide(accountDeletionTestServices),
      );

      assert.deepEqual([...onHost.state.deletedDrives].sort(), [...left.vms].sort());
      assert.deepEqual(cloud.state.deletedDrives, []);
    }),
  );
});
