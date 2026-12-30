import { expect, it } from "@effect/vitest";
import {
  type GitHubSignInStanding,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
} from "@repo/features/integration-wire";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { entityPool } from "@repo/sync";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import type { AppIntegrations } from "./app-state.js";
import { heldIntegrations } from "./integrations-follow.js";
import { windowFocus } from "./window-focus.js";

const WORKSPACE = "workspace-one";

const CONNECTED: GitHubSignInStanding = { status: INTEGRATION_STATUS.CONNECTED };

function githubFollowed(login: string | undefined, settledLogin: string | undefined) {
  return Effect.scoped(
    Effect.gen(function* () {
      const told: AppIntegrations[] = [];
      let settles = 0;
      let named = login;

      const integrations = yield* heldIntegrations({
        seal: (_workspaceId, poll) =>
          poll
            ? Effect.never
            : Effect.succeed({
                url: LIVE_POLL_URL,
                queries: {
                  connections: {
                    capability: LIVE_POLL_URL,
                    queryFingerprint: LIVE_POLL_URL,
                    expiresAt: 0,
                    rows: [],
                    sync: { next: "1" },
                    gone: [],
                  },
                },
                offered: [],
                multiple: [],
              }),
        github: Effect.sync(() =>
          named === undefined ? CONNECTED : { ...CONNECTED, login: named },
        ),
        settle: () =>
          Effect.sync(() => {
            settles += 1;
            named = settledLogin;
          }),
        gate: () => true,
        focus: yield* windowFocus,
        pool: yield* entityPool(),
        tell: (held) => {
          told.push(held);
        },
      });

      yield* integrations.open;
      yield* integrations.hold(WORKSPACE);
      yield* TestClock.adjust("10 seconds");

      return { accounts: told.at(-1)?.[WORKSPACE]?.rows?.accounts, settles };
    }),
  );
}

const NAMED = [
  {
    provider: INTEGRATION_PROVIDER.GITHUB,
    connection: "github",
    label: "octocat",
    status: INTEGRATION_STATUS.CONNECTED,
  },
];

it.effect(
  "a GitHub account is drawn by its login, which a settle is asked for once where unread",
  () =>
    Effect.gen(function* () {
      expect(yield* githubFollowed("octocat", "octocat")).toEqual({ accounts: NAMED, settles: 0 });
      expect(yield* githubFollowed(undefined, "octocat")).toEqual({ accounts: NAMED, settles: 1 });
      expect(yield* githubFollowed(undefined, undefined)).toEqual({
        accounts: undefined,
        settles: 1,
      });
    }),
);
