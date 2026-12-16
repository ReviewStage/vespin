import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, recordedSessionSandbox } from "@repo/database/testing";
import { MEMORY_PROVIDER } from "@repo/sandbox/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Layer } from "effect";
import { expect } from "vitest";
import { LOCAL_AGENT_ENVIRONMENT } from "../../testing/local-agent.js";
import { SOURCE_SANDBOX, sourceCheckout, sourceSandbox } from "../../testing/source-sandbox.js";
import { CHECKOUT_DIFF_OUTCOME, RESTORE_OUTCOME } from "../machine/agent-machine.js";
import { diffCheckout, restoreCheckout } from "./checkout-restore.js";

const OWNER = "user-checkout-restore";

it.layer(getTestDB())("an agent's checkout restored", (it) => {
  it.effect(
    "a checkout only the agent user may write is diffed and restored on a box whose commands run as another user",
    (t) =>
      Effect.gen(function* () {
        const source = sourceCheckout(
          yield* Effect.promise(() => temporaryDirectory(t, "restore-")),
        );

        const started = source.sh(source.checkout, "git", "rev-parse", "HEAD");
        writeFileSync(join(source.checkout, "invites.ts"), "export const ttl = 70;\n");
        const sandbox = sourceSandbox(source);

        const outcomes = yield* Effect.gen(function* () {
          yield* Effect.flatMap(Database, (db) =>
            db
              .insert(user)
              .values({ id: OWNER, name: "Test User", email: `${OWNER}@app.test` })
              .onConflictDoNothing(),
          );
          yield* recordedSessionSandbox(OWNER, SOURCE_SANDBOX.SESSION, {
            provider: MEMORY_PROVIDER,
            namespace: "",
            instanceId: SOURCE_SANDBOX.NAME,
          });
          const sandboxes = sandbox.memory.service;

          const diffed = yield* diffCheckout(sandboxes, {
            sessionId: SOURCE_SANDBOX.SESSION,
            range: { from: started, to: null },
          });

          const restored = yield* restoreCheckout(sandboxes, {
            sessionId: SOURCE_SANDBOX.SESSION,
            snapshot: { commit: started, head: started, branch: "main" },
          });

          return { diffed, restored };
        }).pipe(Effect.provide(Layer.merge(sandbox.memory.layer, LOCAL_AGENT_ENVIRONMENT)));

        expect({
          diffed: outcomes.diffed.outcome,
          changed:
            "diff" in outcomes.diffed && outcomes.diffed.diff.includes("+export const ttl = 70;"),
          restored: outcomes.restored,
          invites: readFileSync(join(source.checkout, "invites.ts"), "utf8"),
        }).toEqual({
          diffed: CHECKOUT_DIFF_OUTCOME.DIFFED,
          changed: true,
          restored: RESTORE_OUTCOME.RESTORED,
          invites: "export const ttl = 1;\n",
        });
      }),
  );
});
