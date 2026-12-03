import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { AUTH_SESSION_END } from "@repo/credentials";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { ACT_KIND } from "@repo/host/acts";
import type { RunProfile } from "@repo/host/app-state";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { noNetwork } from "@repo/wire/testing";
import { Context, Effect, Layer } from "effect";
import { expect, vi } from "vitest";
import { composeMobile, type DeviceSeams, MobileHostTag } from "./compose-mobile.js";
import { STUB_ACCOUNT, stubAuthFetch, stubAuthSession } from "./stub-auth-server.js";

/**
 * compose-mobile.test.ts -- the shared host as the Expo app composes it,
 * over seams a test answers on Node: a fixture run's document lists the
 * Inbox profile's threads, which the Inbox draws, with the Skills
 * experiment on that its composers' `/` offers stand behind, and an act the screens
 * send rides the in-process channel to the host and back, its settings
 * kept in the host's folder for the next launch.
 */

/** The device as a test answers it: Node's files, no address opened, no socket reached, the app always in front, a network NetInfo has not read, a Keychain that keeps no tokens, a sign-in sheet closed at once, and no share token kept. */
const testDevice: DeviceSeams = {
  fileSystem: NodeFileSystem.layer,
  createId: () => crypto.randomUUID(),
  openExternal: () => Promise.resolve(),
  openSheet: () => Promise.resolve(),
  openSocket: () => Effect.succeed({ unreachable: true }),
  onAppActiveChanged: () => () => undefined,
  onNetworkChanged: () => () => undefined,
  tokenVault: { read: Effect.succeed(undefined), write: () => Effect.void, clear: Effect.void },
  authSession: {
    open: () => Promise.resolve({ end: AUTH_SESSION_END.CLOSED }),
    dismiss: () => undefined,
  },
  keepShareToken: () => true,
};

/** The device a flow signs in on against the stubbed account service: its sheet granting at once. */
const stubDevice: DeviceSeams = { ...testDevice, authSession: stubAuthSession };

/** The host stood up in a scope of its own over `stateRoot`, reaching no network, its counts run on the test's own services. */
const standingHost = (
  stateRoot: string,
  fixture: RunProfile | undefined,
  device: DeviceSeams = testDevice,
) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<never>();

    const built = yield* Layer.build(
      composeMobile({
        httpClient: noNetwork,
        fork: (effect) => {
          Effect.runForkWith(services)(effect);
        },
        fixture,
        appVersion: "0.1.0",
        stateRoot,
        device,
      }),
    );

    return Context.get(built, MobileHostTag);
  });

/** A folder of this test's own for the host's files, gone with the scope. */
const ownFolder = Effect.provide(temporaryDirectoryScoped("mobile-host-"), NodeFileSystem.layer);

it.effect(
  "signs in against the stubbed account service as the ios client, keeps its tokens in the Keychain's vault, stands signed in at the next launch, and signs out revoking its token and the share sheet's",
  () => {
    // Each token the share sheet was handed, none standing for its removal.
    const shared: (string | undefined)[] = [];
    // The tokens' text the Keychain keeps, as `keychain-tokens.ts` keeps it.
    let vaulted: string | undefined;

    const device: DeviceSeams = {
      ...stubDevice,
      keepShareToken: (kept) => {
        shared.push(kept?.token);

        return true;
      },
      tokenVault: {
        read: Effect.sync(() => vaulted),
        write: (tokens) =>
          Effect.sync(() => {
            vaulted = tokens;
          }),
        clear: Effect.sync(() => {
          vaulted = undefined;
        }),
      },
    };

    // Each OAuth form the host posted, by the endpoint it went to and the client it named.
    const posted: (readonly [string, string | null])[] = [];

    const recording: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const endpoint = new URL(request.url).pathname.split("/oauth2/")[1];

      if (endpoint !== undefined && request.method === "POST") {
        const form = new URLSearchParams(await request.clone().text());
        posted.push([endpoint, form.get("client_id")]);
      }

      return stubAuthFetch(request);
    };

    return Effect.scoped(
      Effect.gen(function* () {
        // Note that the stub stands as the global `fetch`, as the app stands it, because the session's launch renewal reads the global.
        vi.spyOn(globalThis, "fetch").mockImplementation(recording);
        const root = yield* ownFolder;

        const answer = yield* Effect.scoped(
          Effect.gen(function* () {
            const { acts } = yield* standingHost(root, undefined, device);

            return yield* Effect.promise(() =>
              acts[ACT_KIND.ACCOUNT_BEGIN_SIGN_IN]({ provider: ACCOUNT_PROVIDER.GITHUB }),
            );
          }),
        );

        expect(answer).toMatchObject({
          account: { status: ACCOUNT_STATUS.SIGNED_IN, email: STUB_ACCOUNT.email },
        });

        expect(vaulted).toContain("stub-access");

        const { acts, bridge } = yield* standingHost(root, undefined, device);
        const relaunched = yield* Effect.promise(() => bridge.requestAppState());
        expect(relaunched.account.status).toBe(ACCOUNT_STATUS.SIGNED_IN);

        const signedOut = yield* Effect.promise(() => acts[ACT_KIND.ACCOUNT_SIGN_OUT]());
        expect(signedOut.status).toBe(ACCOUNT_STATUS.SIGNED_OUT);
        expect(vaulted).toBeUndefined();
        expect(posted).toEqual([
          ["token", "ios"],
          ["revoke", "ios"],
        ]);
        // The share sheet held the access token while signed in, never the refresh token, and holds nothing once signed out.
        expect(shared).toContain("stub-access");
        expect(shared).not.toContain("stub-refresh");
        expect(shared.at(-1)).toBeUndefined();
      }),
    ).pipe(Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())));
  },
);
