import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { readAgent } from "@repo/database/models/agent-store";
import { listAutomations } from "@repo/database/models/automation-store";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { AUTOMATION_TARGET } from "@repo/features/automation-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { chiefOfStaffEnsured } from "./chief-of-staff.js";

const services = Layer.mergeAll(getTestDB(), noNetwork, memorySandbox().layer);

it.layer(services)("a new Chief of Staff", (it) => {
  it.effect("wakes itself on weekdays at 9:00 in its owner's time zone", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const workspaceId = yield* openWorkspace(userId);
      yield* writeAccountPreferences(userId, { setupFinished: true });
      yield* writeAccountTimeZone(userId, "America/New_York");

      yield* chiefOfStaffEnsured({ userId, workspaceId });

      const [checkIn, ...others] = yield* listAutomations(userId, { organizationId: workspaceId });
      assert.ok(checkIn !== undefined);
      assert.equal(others.length, 0);
      assert.deepEqual(checkIn.trigger, {
        kind: "schedule",
        cron: "0 9 * * 1-5",
        timezone: "America/New_York",
      });
      assert.equal(checkIn.enabled, true);
      assert.equal(checkIn.targetKind, AUTOMATION_TARGET.SAME_AGENT);
      assert.ok(checkIn.targetAgentId !== null);

      const chief = yield* readAgent(userId, checkIn.targetAgentId);
      assert.equal(Option.getOrThrow(chief).managerRole, MANAGER_ROLE.CHIEF_OF_STAFF);
    }),
  );
});
