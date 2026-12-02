import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { accountPreference } from "@repo/database/schemas/preferences";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { chiefOfStaffEnsured } from "./chief-of-staff.js";

/**
 * chief-of-staff.test.ts -- a member's Chief of Staff, made as a flow they
 * went through asks, starts on their Default permissions as any agent of
 * theirs does. Synthetic accounts.
 */

it.layer(getTestDB())("a member's Chief of Staff as a join makes it", (it) => {
  it.effect("starts on the member's Default permissions", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const ada = `user-${randomUUID()}`;
      yield* db.insert(user).values({ id: ada, name: "Ada", email: `${ada}@app.test` });
      yield* db
        .insert(accountPreference)
        .values({ userId: ada, agentPermissionMode: AGENT_PERMISSION_MODE.ASK });
      const workspaceId = yield* openWorkspace(ada);

      yield* chiefOfStaffEnsured({ userId: ada, workspaceId });

      assert.deepEqual(
        yield* db
          .select({ permissionMode: agentTable.permissionMode })
          .from(agentTable)
          .where(eq(agentTable.userId, ada)),
        [{ permissionMode: AGENT_PERMISSION_MODE.ASK }],
      );
    }),
  );
});
