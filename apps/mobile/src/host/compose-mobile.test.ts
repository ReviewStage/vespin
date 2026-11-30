import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { AUTH_SESSION_END } from "@repo/credentials";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import type { AccountPreferencesAnswerWire } from "@repo/features/account-wire";
import { AGENT_ATTACHMENT_TYPE, QUEUE_CHANGE } from "@repo/features/agent-wire";
import { INBOX_SHOW } from "@repo/features/inbox-list-model";
import { LIVE_READ } from "@repo/features/live-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { TASKS_READ } from "@repo/features/tasks-view";
import { viewChoiceOf } from "@repo/features/view-choice-live";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppStateSnapshot,
  OWN_TRANSCRIPT,
  RUN_PROFILE,
  type RunProfile,
} from "@repo/host/app-state";
import {
  followAppStateOver,
  inboxGroupsIn,
  selectExperiment,
  selectInboxHoldings,
} from "@repo/host/app-state-reads";
import { ForegroundClock, foregroundClockOver } from "@repo/runtime/effect";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { EXPERIMENT, THEME } from "@repo/settings";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { QueryClient } from "@tanstack/react-query";
import { Context, Effect, Layer, Option } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { expect, vi } from "vitest";
import { followAppStateInto } from "./app-state-query.js";
import { composeMobile, type DeviceSeams, MobileHostTag } from "./compose-mobile.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { nodeOpenDatabase } from "./node-sqlite-stand-in.js";
import { STUB_ACCOUNT, stubAuthFetch, stubAuthSession } from "./stub-auth-server.js";

/**
 * compose-mobile.test.ts -- the shared host as the Expo app composes it,
 * over seams a test answers on Node: a fixture run's document lists the
 * Inbox profile's threads, which the Inbox draws, with the Skills
 * experiment on that its composers' `/` offers stand behind, and an act the screens
 * send rides the in-process channel to the host and back, its settings
 * kept in the host's folder for the next launch.
 */

/** A thread the Inbox profile stages, by its title (`@repo/host/fixture-inbox`). */
const STAGED_THREAD = "Who can withdraw an invite?";

/** The question the Inbox profile's Manager stages, which stands on no task. */
const MANAGER_THREAD = "Cut the release?";

/** A notice the Inbox profile stages, which asks nothing, so a reply to it answers no ask. */
const NOTICE = "acceptInvite can add a member twice";

/** A picture's bytes as a reply carries them: a PNG's signature alone, which no reader here draws. */
const PICTURE = "iVBORw0KGgo=";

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

/**
 * The document's version once the host has had many turns to stage the
 * fixture again. Note that each change the store announces stages the
 * fixture again, so a stage that always hands the store something new never
 * lets the version stand.
 */
const settledVersion = (bridge: {
  readonly requestAppState: () => Promise<{ readonly version: number }>;
}) =>
  Effect.gen(function* () {
    yield* Effect.forEach(Array.from({ length: 50 }), () => Effect.yieldNow, { discard: true });

    return (yield* Effect.promise(() => bridge.requestAppState())).version;
  });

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

/** Every holder of Inbox items in the host's document, grouped over the task list as a screen's collections follow it, once its first read is written. */
const inboxGroupsOver = (bridge: Parameters<typeof followAppStateInto>[0]) =>
  Effect.gen(function* () {
    const following = yield* Effect.acquireRelease(
      Effect.sync(() => followAppStateInto(bridge, new QueryClient())),
      (followed) => Effect.sync(() => followed.stop()),
    );

    yield* Effect.promise(() => following.written);
    const state = following.held();
    expect(state).toBeDefined();

    return state === undefined
      ? []
      : inboxGroupsIn(
          selectInboxHoldings(state),
          following.taskList.tasks.toArray,
          undefined,
          following.taskList.agents.toArray,
        );
  });

/** A folder of this test's own for the host's files, gone with the scope. */
const ownFolder = Effect.provide(temporaryDirectoryScoped("mobile-host-"), NodeFileSystem.layer);

it.effect(
  "a fixture run's document lists the Inbox profile's threads, signed in as its account with Skills on and its task list read",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { bridge } = yield* standingHost(root, RUN_PROFILE.INBOX);

        const state = yield* Effect.promise(() => bridge.requestAppState());

        expect(state.account.status).toBe(ACCOUNT_STATUS.SIGNED_IN);

        const titles = (yield* inboxGroupsOver(bridge)).flatMap(({ items }) =>
          items.map(({ title }) => title),
        );

        expect(titles).toContain(STAGED_THREAD);
        expect(titles).toContain(MANAGER_THREAD);
        // Note that a `/` in any of the app's composers offers skills only while the account has Skills on (`use-skill-offer.ts`).
        expect(selectExperiment(EXPERIMENT.SKILLS)(state)).toBe(true);
        // Note that Search says nothing matched only once the task list stands read (`use-search.ts`), so a staged list that stood unread kept a miss reading for good.
        expect(state.tasks.listStatus).toBe(TASKS_READ.READY);
      }),
    ),
);

it.effect(
  "the host stands on the device's foreground clock, so the loops it arms and the acts it answers measure their deadlines on it",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const services = yield* Effect.context<never>();
        const foregroundClock = foregroundClockOver(() => 0, true);

        const built = yield* Layer.build(
          composeMobile({
            httpClient: noNetwork,
            fork: (effect) => {
              Effect.runForkWith(services)(effect);
            },
            fixture: undefined,
            appVersion: "0.1.0",
            stateRoot: root,
            device: { ...testDevice, foregroundClock },
          }),
        );

        expect(Context.get(built, ForegroundClock)).toBe(foregroundClock);
      }),
    ),
);

it.effect("a phone whose network is down stands offline in the document at once", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const root = yield* ownFolder;

      const { bridge } = yield* standingHost(root, undefined, {
        ...testDevice,
        onNetworkChanged: (listener) => {
          listener(false);

          return () => undefined;
        },
      });

      // Note that the network watch writes from a fiber of its own, so the host is given turns to run it first.
      yield* settledVersion(bridge);
      const state = yield* Effect.promise(() => bridge.requestAppState());

      expect(state.network.online).toBe(false);
    }),
  ),
);

it.effect(
  "a fixture run on the large Inbox lists as many threads and Manager chat threads as a busy real account, so a timing run measures that size",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { bridge } = yield* standingHost(root, RUN_PROFILE.INBOX_LARGE);

        const threads = (yield* inboxGroupsOver(bridge)).flatMap(({ items }) => items);
        const state = yield* Effect.promise(() => bridge.requestAppState());
        const chats = state[LIVE_READ.MANAGER_THREADS][signedInAccountId(state.account) ?? ""];

        expect(threads.length).toBeGreaterThan(600);
        expect(chats?.rows?.threads.length).toBeGreaterThan(50);
      }),
    ),
);

it.effect(
  "a fixture run settles once a task is marked read, rather than staging its list again forever",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { acts, bridge } = yield* standingHost(root, RUN_PROFILE.INBOX);

        const following = yield* Effect.acquireRelease(
          Effect.sync(() => followAppStateInto(bridge, new QueryClient())),
          (followed) => Effect.sync(() => followed.stop()),
        );

        yield* Effect.promise(() => following.written);

        const task = following.taskList.tasks.toArray.find(
          ({ name }) => name === "Weekly digest email",
        );

        expect(task).toBeDefined();

        yield* Effect.promise(() =>
          acts[ACT_KIND.TASKS_MARK_READ]({ taskId: task?.id ?? "", readMark: READ_MARK.READ }),
        );

        const first = yield* settledVersion(bridge);
        const second = yield* settledVersion(bridge);

        expect(second).toBe(first);
      }),
    ),
);

it.effect(
  "a fixture run's thread marked read leaves a Manager's thread standing in the Inbox",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { acts, bridge } = yield* standingHost(root, RUN_PROFILE.INBOX);
        const groups = yield* inboxGroupsOver(bridge);

        const opened = groups
          .flatMap(({ items }) => items)
          .find(({ title }) => title === STAGED_THREAD);

        expect(opened).toBeDefined();

        // Note that opening a thread marks it read, which the run lays over the document it staged.
        yield* Effect.promise(() =>
          acts[ACT_KIND.AGENTS_INBOX_READ_STATE]({ itemId: opened?.id ?? "", unread: false }),
        );
        yield* settledVersion(bridge);

        const titles = (yield* inboxGroupsOver(bridge)).flatMap(({ items }) =>
          items.map(({ title }) => title),
        );

        expect(titles).toContain(MANAGER_THREAD);
      }),
    ),
);

it.effect(
  "a fixture run moves its agent's queued messages as a reorder asks, and settles once it has",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { acts, bridge } = yield* standingHost(root, RUN_PROFILE.INBOX);

        const queued = (state: Awaited<ReturnType<typeof bridge.requestAppState>>) =>
          Object.entries(state[LIVE_READ.TRANSCRIPT]).flatMap(([agentId, held]) => {
            const queue = held?.[OWN_TRANSCRIPT]?.rows?.word?.queue;

            return queue === undefined
              ? []
              : [{ agentId, ids: queue.messages.map(({ id }) => id) }];
          });

        const [staged] = queued(yield* Effect.promise(() => bridge.requestAppState()));
        const [firstId, secondId] = staged?.ids ?? [];

        expect(staged?.ids).toHaveLength(2);

        yield* Effect.promise(() =>
          acts[ACT_KIND.AGENTS_QUEUE]({
            agentId: staged?.agentId ?? "",
            change: { change: QUEUE_CHANGE.REORDER, order: [secondId ?? "", firstId ?? ""] },
          }),
        );

        const first = yield* settledVersion(bridge);
        const second = yield* settledVersion(bridge);
        const [moved] = queued(yield* Effect.promise(() => bridge.requestAppState()));

        expect(moved?.ids).toEqual([secondId, firstId]);
        expect(second).toBe(first);
      }),
    ),
);

it.effect(
  "a fixture run keeps the Inbox scope its ⋯ chooses, so the Inbox lists that scope rather than standing on Open",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { acts, bridge } = yield* standingHost(root, RUN_PROFILE.INBOX);

        // Note that the account's choices read answered with none at launch, so a screen waiting on the read reads it.
        const choicesOf = (state: Awaited<ReturnType<typeof bridge.requestAppState>>) =>
          state[LIVE_READ.VIEW_CHOICES][signedInAccountId(state.account) ?? ""]?.rows;

        expect(choicesOf(yield* Effect.promise(() => bridge.requestAppState()))).toEqual([]);

        yield* Effect.promise(() =>
          acts[ACT_KIND.VIEW_CHOICE_WRITE]({
            id: crypto.randomUUID(),
            key: VIEW_CHOICE_KEY.INBOX_SHOW,
            workspaceId: null,
            value: INBOX_SHOW.REMINDERS,
          }),
        );

        yield* settledVersion(bridge);
        const rows = choicesOf(yield* Effect.promise(() => bridge.requestAppState())) ?? [];

        expect(viewChoiceOf(rows, VIEW_CHOICE_KEY.INBOX_SHOW, null)).toEqual(
          Option.some(INBOX_SHOW.REMINDERS),
        );
      }),
    ),
);

it.effect(
  "a fixture run's thread carries back a reply's picture, which reads back by its attachment",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { acts, bridge } = yield* standingHost(root, RUN_PROFILE.INBOX);
        const groups = yield* inboxGroupsOver(bridge);
        const notice = groups.flatMap(({ items }) => items).find(({ title }) => title === NOTICE);

        expect(notice).toBeDefined();
        const itemId = notice?.id ?? "";
        const clientKey = crypto.randomUUID();

        yield* Effect.promise(() =>
          acts[ACT_KIND.AGENTS_INBOX_MESSAGE]({
            itemId,
            text: "",
            attachments: [
              { name: "Picture 1", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data: PICTURE },
            ],
            clientKey,
          }),
        );

        yield* settledVersion(bridge);

        const read = (yield* inboxGroupsOver(bridge))
          .flatMap(({ items }) => items)
          .find(({ id }) => id === itemId);

        const reply = read?.thread?.find((message) => message.clientKey === clientKey);
        const [file] = reply?.files ?? [];

        expect(file?.name).toBe("Picture 1");

        const bytes = yield* Effect.promise(() =>
          acts[ACT_KIND.AGENTS_INBOX_ATTACHMENT]({
            itemId,
            attachmentId: file?.attachmentId ?? "",
          }),
        );

        expect(bytes).toEqual({ contentType: AGENT_ATTACHMENT_TYPE.PNG, base64: PICTURE });
      }),
    ),
);

it.effect(
  "a setting written over the act port in one launch is read back by the next, from the host's folder",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;

        const written = yield* Effect.scoped(
          Effect.gen(function* () {
            const { acts } = yield* standingHost(root, undefined);

            return yield* Effect.promise(() =>
              acts[ACT_KIND.SETTING_UPDATE]({ field: "theme", value: THEME.DARK }),
            );
          }),
        );

        expect(written.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

        const { bridge } = yield* standingHost(root, undefined);
        const reread = yield* Effect.promise(() => bridge.requestAppState());

        expect(reread.settings?.stored.theme).toBe(THEME.DARK);
      }),
    ),
);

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

it.effect(
  "a launch signed in stands with the account the Keychain holds while the account's concerns still open beside it",
  () => {
    // The tokens' text the Keychain keeps, as `keychain-tokens.ts` keeps it.
    let vaulted: string | undefined;

    const keychain: DeviceSeams = {
      ...stubDevice,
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

    // Whether the test has ended, so the kept collections' open is refused rather than held, since its acquire waits out an interruption.
    let ended = false;
    // Refuses the open the relaunch holds, once the test ends.
    let refuseOpen = (): void => undefined;

    // Note that the kept collections' database answers only as the test ends, which holds the account's opening at its local store, so the relaunch stands only where the screens stand beside the opening.
    const holdsItsOpening: DeviceSeams = {
      ...keychain,
      localDatabaseDriver: expoSqliteDriver(
        nodeOpenDatabase,
        () =>
          new Promise((_opened, refused) => {
            refuseOpen = () => refused(new Error("The test ended."));

            if (ended) refuseOpen();
          }),
      ),
    };

    return Effect.scoped(
      Effect.gen(function* () {
        // Note that the stub stands as the global `fetch`, as the app stands it, because the session's launch renewal reads the global.
        vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
          stubAuthFetch(new Request(input, init)),
        );
        const root = yield* ownFolder;

        yield* Effect.scoped(
          Effect.gen(function* () {
            const { acts } = yield* standingHost(root, undefined, keychain);

            yield* Effect.promise(() =>
              acts[ACT_KIND.ACCOUNT_BEGIN_SIGN_IN]({ provider: ACCOUNT_PROVIDER.GITHUB }),
            );
          }),
        );

        const { bridge } = yield* standingHost(root, undefined, holdsItsOpening);
        // Note that the held open is refused before the host closes, since its close waits for the opening to end.
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            ended = true;
            refuseOpen();
          }),
        );
        const relaunched = yield* Effect.promise(() => bridge.requestAppState());

        expect(relaunched.account).toMatchObject({
          status: ACCOUNT_STATUS.SIGNED_IN,
          email: STUB_ACCOUNT.email,
        });
      }),
    ).pipe(Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())));
  },
);

it.effect(
  "a live run reads the account's experiments from the service, so the Inbox feed stands where the answer has it on, and not where it names none",
  () => {
    // The experiments the service answers the account's preferences with; none names no part at all.
    let named: Readonly<Record<string, boolean>> | undefined;

    // The account's preferences as the service answers them, then the stub's own for the rest.
    const answering: typeof globalThis.fetch = (input, init) => {
      const request = new Request(input, init);

      if (new URL(request.url).pathname !== HOSTED_SERVICE_PATH.ACCOUNT_PREFERENCES) {
        return stubAuthFetch(request);
      }

      const answer: AccountPreferencesAnswerWire =
        named === undefined ? { preferences: {} } : { preferences: {}, experiments: named };

      return Promise.resolve(Response.json(answer));
    };

    // Whether the Inbox feed stands once a launch signed in has read the account's preferences.
    const feedOnceRead = Effect.scoped(
      Effect.gen(function* () {
        const root = yield* ownFolder;
        const { acts, bridge } = yield* standingHost(root, undefined, stubDevice);

        // Note that the preferences are read from a fiber of their own once the account signs in, so the document is followed from before the sign-in until it says they were read.
        const read = yield* Effect.acquireRelease(
          Effect.sync(() => {
            const { promise: done, resolve: settle } = Promise.withResolvers<AppStateSnapshot>();

            const followed = followAppStateOver(
              bridge,
              (state) => {
                if (state.settings?.accountRead === true) settle(state);

                return undefined;
              },
              () => undefined,
            );

            return { done, followed };
          }),
          ({ followed }) => Effect.sync(() => followed.stop()),
        );

        yield* Effect.promise(() =>
          acts[ACT_KIND.ACCOUNT_BEGIN_SIGN_IN]({ provider: ACCOUNT_PROVIDER.GITHUB }),
        );

        return selectExperiment(EXPERIMENT.INBOX_FEED)(yield* Effect.promise(() => read.done));
      }),
    ).pipe(
      // Note that Effect keeps the first global `fetch` it read as the default for every later call, which an earlier test's stands for, so the host is handed this test's.
      Effect.provideService(FetchHttpClient.Fetch, answering),
    );

    return Effect.gen(function* () {
      // Note that the stub stands as the global `fetch` too, as the app stands it, because the session's renewal reads the global.
      vi.spyOn(globalThis, "fetch").mockImplementation(answering);

      named = { [EXPERIMENT.INBOX_FEED]: true };
      expect(yield* feedOnceRead).toBe(true);

      named = undefined;
      expect(yield* feedOnceRead).toBe(false);
    }).pipe(Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())));
  },
);
