import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { automation } from "../../schemas/automation.js";
import { device } from "../../schemas/device.js";
import { memory, memoryRecall } from "../../schemas/memory.js";
import { accountPreference } from "../../schemas/preferences.js";
import { conversations, messages } from "../../schemas/storage.js";
import { CONVERSATION_KIND } from "../../storage-vocabulary.js";
import { DEVICE_LAYOUT, getTestDB, openAccount, openWorkspace } from "../../testing/index.js";
import { registerDevice } from "../device-store.js";
import { keepRunsOnPick } from "../runs-on-pick.js";

it.layer(getTestDB())("a deleted parent", (it) => {
  it.effect("device leaves its automations and its member's pick with no device", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const userId = yield* openAccount;
      const organizationId = yield* openWorkspace(userId);
      const deviceId = randomUUID();
      const runsOn = { machine: AGENT_MACHINE.DEVICE, deviceId };
      yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });
      yield* keepRunsOnPick(userId, runsOn);
      yield* db.insert(automation).values({
        userId,
        organizationId,
        name: "Every morning",
        enabled: true,
        triggerKind: AUTOMATION_TRIGGER.SCHEDULE,
        trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage the issues" },
        guards: AUTOMATION_DEFAULT_GUARDS,
        runsOnMachine: AGENT_MACHINE.DEVICE,
        runsOnDeviceId: deviceId,
      });

      yield* db.delete(device).where(eq(device.id, deviceId));

      expect(
        yield* db
          .select({ deviceId: automation.runsOnDeviceId })
          .from(automation)
          .where(eq(automation.userId, userId)),
      ).toEqual([{ deviceId: null }]);
      expect(
        yield* db
          .select({ deviceId: accountPreference.runsOnDeviceId })
          .from(accountPreference)
          .where(eq(accountPreference.userId, userId)),
      ).toEqual([{ deviceId: null }]);
    }),
  );

  it.effect("message takes its recalls with it and leaves the memory it wrote", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const userId = yield* openAccount;
      const organizationId = yield* openWorkspace(userId);
      const conversationId = randomUUID();
      const messageId = randomUUID();
      const memoryId = randomUUID();
      const now = new Date(0);
      yield* db
        .insert(conversations)
        .values({ id: conversationId, userId, kind: CONVERSATION_KIND.AGENT });
      yield* db.insert(messages).values({
        id: messageId,
        userId,
        conversationId,
        seq: 1,
        clientId: messageId,
        role: MESSAGE_ROLE.USER,
        parts: [],
        placedAt: now,
      });
      yield* db.insert(memory).values({
        id: memoryId,
        organizationId,
        userId,
        messageId,
        text: "Deploys go out on merge.",
        createdAt: now,
        updatedAt: now,
      });
      yield* db
        .insert(memoryRecall)
        .values({ organizationId, memoryId, messageId, recalledAt: now });

      yield* db.delete(messages).where(eq(messages.id, messageId));

      expect(
        yield* db
          .select({ id: memory.id, messageId: memory.messageId })
          .from(memory)
          .where(eq(memory.organizationId, organizationId)),
      ).toEqual([{ id: memoryId, messageId: null }]);
      expect(
        yield* db.select().from(memoryRecall).where(eq(memoryRecall.memoryId, memoryId)),
      ).toEqual([]);
    }),
  );
});
