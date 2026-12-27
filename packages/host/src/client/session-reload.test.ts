import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { Effect } from "effect";
import { TEST_RUN } from "../testing/app-state.js";
import { AppStateStore, initialAppState } from "./app-state-store.js";
import { linkSessionReload } from "./session-reload.js";

const signedIn = (id: string) =>
  ({
    status: ACCOUNT_STATUS.SIGNED_IN,
    id,
    email: `${id}@app.test`,
    provider: ACCOUNT_PROVIDER.GITHUB,
  }) as const;

const settled = Effect.repeat(Effect.yieldNow, { times: 20 });

function linked() {
  return Effect.gen(function* () {
    let reloads = 0;
    const state = new AppStateStore(initialAppState(TEST_RUN, false, []), yield* Effect.context());
    yield* linkSessionReload({
      state,
      reload: () => {
        reloads += 1;
      },
    });
    yield* settled;

    return { state, reloads: () => reloads };
  });
}

it.effect("another account signed in under the same cookie loads the tab again, once", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const tab = yield* linked();
      tab.state.update({ account: signedIn("user-dana") });
      yield* settled;
      tab.state.update({ account: signedIn("user-eli") });
      yield* settled;
      tab.state.update({ account: signedIn("user-dana") });
      yield* settled;
      assert.equal(tab.reloads(), 1);
    }),
  ),
);
