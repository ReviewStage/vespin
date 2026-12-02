import { HELD_TURN_LOCK_SEED } from "@repo/service/testing/scripted-agent-sessions";
import { Client } from "pg";
import { suiteDatabaseUrl } from "./member.js";
import { expect, test as signedInTest } from "./signed-in.js";

interface HeldTurn {
  readonly letGo: () => Promise<void>;
}

export const test = signedInTest.extend<{ heldTurn: HeldTurn }>({
  heldTurn: async ({ signedIn }, use) => {
    expect(signedIn.taskId).toBeDefined();
    const client = new Client({ connectionString: suiteDatabaseUrl() });
    await client.connect();

    try {
      await client.query("select pg_advisory_lock(hashtextextended($1, $2))", [
        signedIn.taskId,
        HELD_TURN_LOCK_SEED,
      ]);

      await use({
        letGo: async () => {
          await client.query("select pg_advisory_unlock_all()");
        },
      });
    } finally {
      await client.end();
    }
  },
});

export { expect };
