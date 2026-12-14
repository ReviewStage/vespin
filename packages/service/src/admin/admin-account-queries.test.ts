import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { user } from "@repo/database/schemas/auth";
import { fakeWorkspaceSeams, getTestDB } from "@repo/database/testing";
import { ADMIN_METRICS_WINDOW } from "@repo/features/admin-wire";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import { readAdminAccountSource } from "./admin-account-queries.js";

const NOW = Date.UTC(2026, 11, 14);

it.layer(getTestDB())("an account's support page", (it) => {
  it.effect(
    "names the account's personal workspace for its owner, not its stored name, and lists no other account's",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const seams = yield* fakeWorkspaceSeams;
        const [ada, grace] = [`user-${randomUUID()}`, `user-${randomUUID()}`];
        yield* db.insert(user).values([
          { id: ada, name: "Ada Lovelace", email: `${ada}@app.test` },
          { id: grace, name: "Grace Hopper", email: `${grace}@app.test` },
        ]);

        const personal = Option.getOrThrow(yield* ensurePersonalWorkspace(ada, seams));
        yield* ensurePersonalWorkspace(grace, seams);

        const source = yield* readAdminAccountSource({
          userId: ada,
          now: NOW,
          windowDays: ADMIN_METRICS_WINDOW.WEEK,
        });

        expect(source.workspaces.map(({ id, name }) => ({ id, name }))).toEqual([
          { id: personal, name: "Ada Lovelace" },
        ]);
      }),
  );
});
