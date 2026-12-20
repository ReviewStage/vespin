import { writeFileSync } from "node:fs";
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
import { CHECKOUT_DIFF_OUTCOME } from "../machine/agent-machine.js";
import { diffCheckout } from "./checkout-restore.js";

const OWNER = "user-checkout-restore";

it.layer(getTestDB())("an agent's checkout diffed", (it) => {
  it.effect(
    "a checkout only the agent user may write is diffed on a box whose commands run as another user",
    (t) =>
      Effect.gen(function* () {
        const source = sourceCheckout(
          yield* Effect.promise(() => temporaryDirectory(t, "restore-")),
        );

        const started = source.sh(source.checkout, "git", "rev-parse", "HEAD");
        writeFileSync(join(source.checkout, "invites.ts"), "export const ttl = 70;\n");
        const sandbox = sourceSandbox(source);

        const diffed = yield* Effect.gen(function* () {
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

          return yield* diffCheckout(sandboxes, {
            sessionId: SOURCE_SANDBOX.SESSION,
            range: { from: started, to: null },
          });
        }).pipe(Effect.provide(Layer.merge(sandbox.memory.layer, LOCAL_AGENT_ENVIRONMENT)));

        expect({
          diffed: diffed.outcome,
          changed: "diff" in diffed && diffed.diff.includes("+export const ttl = 70;"),
        }).toEqual({
          diffed: CHECKOUT_DIFF_OUTCOME.DIFFED,
          changed: true,
        });
      }),
  );
});
