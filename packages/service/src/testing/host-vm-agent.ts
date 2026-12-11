import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { registerDevice } from "@repo/database/models/device-store";
import { agentTable } from "@repo/database/schemas/agent";
import { DEVICE_LAYOUT } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";

export const movedOntoHostVm = (userId: string, agentId: string, deviceName: string) =>
  Effect.gen(function* () {
    const deviceId = randomUUID();
    yield* registerDevice(userId, { id: deviceId, name: deviceName, ...DEVICE_LAYOUT });

    yield* (yield* Database)
      .update(agentTable)
      .set({ machine: AGENT_MACHINE.DEVICE, sandboxProvider: SANDBOX_PROVIDER.HOST, deviceId })
      .where(eq(agentTable.id, agentId));
  });
