import { expect, it } from "@effect/vitest";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { Effect } from "effect";
import { AccountClient } from "./account/client.js";
import { type CliAccountStore, CliStoreFailed, storedAccountCredential } from "./cli-account.js";

it.effect("a sign-in store that cannot be read fails with the store's own message", () =>
  Effect.gen(function* () {
    const unreadable = Effect.fail(
      new CliStoreFailed({ message: "The Keychain could not be read (36)." }),
    );

    const store: CliAccountStore = {
      read: unreadable,
      write: () => unreadable,
      clear: unreadable,
    };

    const client = new AccountClient({ baseUrl: "https://service.example.test", clientId: "cli" });
    const failed = yield* Effect.flip(storedAccountCredential(store, client, () => Effect.void));

    expect(failed.message).toBe("The Keychain could not be read (36).");
    expect(failed.exit).toBe(CLI_EXIT.REFUSED);
  }),
);
