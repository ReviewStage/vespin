import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import type { ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
import { getTestDB, openAccount } from "@repo/database/testing";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_CLOSE_CODE,
  BROWSER_LIVE_CLOSE_REASON,
  BROWSER_LIVE_KEY_ACTION,
  BROWSER_LIVE_MOUSE_ACTION,
  BROWSER_LIVE_MOUSE_BUTTON,
  BROWSER_LIVE_REFUSAL,
  BROWSER_LIVE_SERVER,
  BROWSER_VIEWPORT_PRESET,
  BROWSER_VIEWPORT_PRESET_SIZE,
  type BrowserLiveClientMessage,
} from "@repo/features/browser-live-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { SandboxRegistry } from "@repo/sandbox";
import { type Cause, Context, Effect, Fiber, Layer, Option, Queue, Stream } from "effect";
import { expect } from "vitest";
import { agentBrowserOver } from "../agents/browser/agent-browser.js";
import { DESKTOP_LIVE } from "../agents/desktop/desktop-live-bridge.js";
import type { RelayFrame } from "../http/relay-socket.js";
import {
  FAKE_IMAGE,
  type FakeCdpAnswer,
  type FakeCdpCommand,
  type FakeCdpPeer,
  fakeCdpDialer,
  fakeCdpPeer,
  fakePortProxyKey,
  fakeSandboxApi,
  recordedFakeSandbox,
} from "../testing/agent-browser-fake.js";
import type { BrowserLiveDependencies, BrowserLiveViewer } from "./contract.js";
import { relayBrowserTab } from "./relay.js";

const SESSION = "wrun_live_fixture";
const TARGET = "page-live";
const TARGET_SESSION = "target-session-1";
const LET_GO = "Input.letGo";
const MEMBER = "member-1";
const TASK = "0f9e8d7c-6b5a-4f3e-8d2c-1b0a9f8e7d6c";

const ASK = {
  userId: MEMBER,
  place: { agentId: "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d" },
  tabId: "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d",
};

const CONVERSATION = "conversation-agent";

function reachedTab(agent: ReachedBrowserTab["agent"] | undefined): ReachedBrowserTab {
  return {
    tab: {
      id: ASK.tabId,
      conversationId: CONVERSATION,
      taskId: TASK,
      targetId: TARGET,
      address: "https://example.test/start",
      title: "Start",
      openedBy: AGENT_BROWSER_TAB_OPENER.AGENT,
      openedByUserId: null,
      driverUserId: null,
      heldUntil: null,
      createdAt: new Date(0),
      lastActedAt: new Date(0),
      cursorX: null,
      cursorY: null,
      cursorKind: null,
      cursorViewportW: null,
      cursorViewportH: null,
      cursorAt: null,
    },
    agent:
      agent === undefined
        ? { id: "agent-1", userId: "starter-1", githubAccess: GITHUB_ACCESS.APP }
        : agent,
  };
}

const scriptedViewer = Effect.gen(function* () {
  const inbound = yield* Queue.make<RelayFrame, Cause.Done>();
  const sent: RelayFrame[] = [];
  const closed: number[] = [];

  const viewer: BrowserLiveViewer = {
    frames: Stream.fromQueue(inbound),
    send: (frame) => Effect.sync(() => void sent.push(frame)),
    close: (code) =>
      Effect.andThen(
        Effect.sync(() => void closed.push(code)),
        Queue.end(inbound),
      ),
    buffered: Effect.succeed(0),
  };

  const messages = () => sent.flatMap((frame) => ("text" in frame ? [JSON.parse(frame.text)] : []));

  return {
    viewer,
    push: (message: BrowserLiveClientMessage) =>
      Queue.offer(inbound, { text: JSON.stringify(message) }),
    leave: Queue.end(inbound),
    messages,
    ofType: (type: string) => messages().filter((message) => message.type === type),
    closed,
  };
});

function liveBrowser(
  options: {
    readonly pages?: readonly { targetId: string; url: string; title: string }[];
    readonly mouseHangs?: boolean;
    readonly page?: ReadonlyMap<string, FakeCdpAnswer>;
  } = {},
) {
  return Effect.gen(function* () {
    const commands: FakeCdpCommand[] = [];

    const peer = yield* fakeCdpPeer({
      pages: options.pages ?? [
        { targetId: TARGET, url: "https://example.test/start", title: "Start" },
      ],
      answer: (command) => {
        commands.push(command);

        if (command.method === "Target.attachToTarget")
          return { result: { sessionId: TARGET_SESSION } };

        if (command.method === "Target.getTargets") return undefined;

        if (command.method === "Page.getNavigationHistory") {
          return { result: { currentIndex: 1, entries: [{ id: 10 }, { id: 11 }, { id: 12 }] } };
        }

        if (options.mouseHangs === true && command.method === "Input.dispatchMouseEvent") {
          return { silent: true };
        }

        const read = options.page?.get(command.method);

        if (read !== undefined) return read;

        return { result: {} };
      },
    });

    const sandbox = fakeSandboxApi({ status: "running", sessionId: SESSION });
    yield* recordedFakeSandbox(yield* openAccount, SESSION);

    const browser = agentBrowserOver(
      sandbox.api,
      fakeCdpDialer(peer),
      FAKE_IMAGE,
      Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, sandbox.registry),
    );

    return { peer, browser, commands };
  });
}

function world(
  browser: BrowserLiveDependencies["browser"],
  options: { readonly reached?: ReachedBrowserTab; readonly session?: Option.Option<string> } = {},
) {
  let row: ReachedBrowserTab | undefined = options.reached ?? reachedTab(undefined);
  const handedBack: string[] = [];
  const notedPages: { readonly targetId: string; readonly address: string }[] = [];

  const setDriver = (driverUserId: string | null, heldUntil: Date | null) => {
    if (row !== undefined) row = { ...row, tab: { ...row.tab, driverUserId, heldUntil } };
  };

  const drivenBy = (now: Date) => {
    const tab = row?.tab;

    if (tab?.driverUserId == null || tab.heldUntil === null) return null;

    return tab.heldUntil.getTime() > now.getTime() ? tab.driverUserId : null;
  };

  const counted: string[] = [];

  const deps: BrowserLiveDependencies = {
    readTab: () => Effect.sync(() => Option.fromUndefinedOr(row)),
    sessionOf: () => Effect.succeed(options.session ?? Option.some(SESSION)),
    browser,
    takeOver: (_tab, userId, heldUntil, now) =>
      Effect.sync(() => {
        const driver = drivenBy(now);

        if (driver !== null && driver !== userId) return false;
        setDriver(userId, heldUntil);

        return true;
      }),
    renew: (_tab, userId, heldUntil, now) =>
      Effect.sync(() => {
        if (drivenBy(now) !== userId) return false;
        setDriver(userId, heldUntil);

        return true;
      }),
    handBack: (_tab, userId) =>
      Effect.sync(() => {
        if (row?.tab.driverUserId !== userId) return false;
        handedBack.push(userId);
        setDriver(null, null);

        return true;
      }),
    letGo: (cdp, sessionId) => Effect.ignore(cdp.send({ method: LET_GO, sessionId })),
    counted: (_userId, _agentId, tool) => Effect.sync(() => void counted.push(tool)),
    holdSandbox: () => Effect.void,
    releaseSandbox: () => Effect.void,
    notePage: (_tab, targetId, page) =>
      Effect.sync(() => void notedPages.push({ targetId, address: page.address })),
  };

  return {
    deps,
    handedBack,
    counted,
    notedPages,
    close: () => {
      row = undefined;
    },
    driveAs: (userId: string, heldUntil: Date) => setDriver(userId, heldUntil),
    reopenAs: (targetId: string) => {
      if (row !== undefined) row = { ...row, tab: { ...row.tab, targetId } };
    },
  };
}

function until(condition: () => boolean) {
  return Effect.gen(function* () {
    for (let step = 0; step < 500 && !condition(); step += 1) yield* Effect.yieldNow;
    assert.ok(condition(), "the relay reached the state the test waits on");
  });
}

const inputs = (commands: readonly FakeCdpCommand[]) =>
  commands.filter((command) => command.method.startsWith("Input."));

function started(peer: FakeCdpPeer, commands: readonly FakeCdpCommand[], run: Effect.Effect<void>) {
  return Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(run);
    yield* until(() => commands.some((command) => command.method === "Page.startScreencast"));

    return { fiber, peer };
  });
}

const _CLICK = {
  type: BROWSER_LIVE_CLIENT.MOUSE,
  action: BROWSER_LIVE_MOUSE_ACTION.DOWN,
  x: 320,
  y: 100,
  button: BROWSER_LIVE_MOUSE_BUTTON.LEFT,
  buttons: 1,
  clickCount: 1,
  modifiers: 0,
} as const;

it.layer(Layer.mergeAll(getTestDB(), fakePortProxyKey))("a live browser tab relayed", (it) => {
  it.effect(
    "a tab the member stopped reaching while its browser was reached is never cast, and a store that could not say closes as unavailable",
    () =>
      Effect.gen(function* () {
        const revoked = yield* liveBrowser();
        const revokedPanel = yield* scriptedViewer;
        const revokedStore = world(revoked.browser);
        yield* Effect.scoped(
          relayBrowserTab(revokedPanel.viewer, ASK, reachedTab(undefined), {
            ...revokedStore.deps,
            browser: {
              connect: (sessionId) =>
                Effect.andThen(
                  Effect.sync(() => revokedStore.close()),
                  revoked.browser.connect(sessionId),
                ),
            },
          }),
        );
        assert.deepEqual(revokedPanel.closed, [
          BROWSER_LIVE_CLOSE_CODE[BROWSER_LIVE_CLOSE_REASON.GONE],
        ]);
        assert.ok(!revoked.commands.some((command) => command.method === "Page.startScreencast"));

        const failing = yield* liveBrowser();
        const failingPanel = yield* scriptedViewer;
        const failingStore = world(failing.browser);
        let connected = false;
        yield* Effect.scoped(
          relayBrowserTab(failingPanel.viewer, ASK, reachedTab(undefined), {
            ...failingStore.deps,
            readTab: (...args) =>
              connected ? Effect.fail("store unavailable") : failingStore.deps.readTab(...args),
            browser: {
              connect: (sessionId) =>
                Effect.andThen(
                  Effect.sync(() => {
                    connected = true;
                  }),
                  failing.browser.connect(sessionId),
                ),
            },
          }),
        );
        assert.deepEqual(failingPanel.closed, [
          BROWSER_LIVE_CLOSE_CODE[BROWSER_LIVE_CLOSE_REASON.UNAVAILABLE],
        ]);
        assert.ok(!failing.commands.some((command) => command.method === "Page.startScreencast"));
      }),
  );

  const KEY_A = {
    type: BROWSER_LIVE_CLIENT.KEY,
    action: BROWSER_LIVE_KEY_ACTION.DOWN,
    key: "a",
    code: "KeyA",
    keyCode: 65,
    modifiers: 0,
  } as const;

  function drivenTab(userId: string, heldUntil: Date, agent?: ReachedBrowserTab["agent"]) {
    const reached = reachedTab(agent);

    return { ...reached, tab: { ...reached.tab, driverUserId: userId, heldUntil } };
  }

  const AN_HOUR_IN = new Date(Date.UTC(1970, 0, 1, 1));

  it.effect(
    "a reconnecting socket of the takeover's member drives without taking the tab over again, and another member's socket is refused",
    () =>
      Effect.gen(function* () {
        const { peer, browser, commands } = yield* liveBrowser();
        const own = yield* scriptedViewer;
        const other = yield* scriptedViewer;
        const store = world(browser, { reached: drivenTab(MEMBER, AN_HOUR_IN) });

        const relay = (panel: Effect.Success<typeof scriptedViewer>, userId: string) =>
          Effect.scoped(
            relayBrowserTab(panel.viewer, { ...ASK, userId }, reachedTab(undefined), store.deps),
          );

        const mine = yield* started(peer, commands, relay(own, MEMBER));
        const theirs = yield* Effect.forkChild(relay(other, "member-2"));
        yield* until(() => other.ofType(BROWSER_LIVE_SERVER.DRIVER).length > 0);
        assert.equal(own.ofType(BROWSER_LIVE_SERVER.DRIVER).at(-1)?.yours, true);
        assert.equal(other.ofType(BROWSER_LIVE_SERVER.DRIVER).at(-1)?.yours, false);

        yield* other.push(KEY_A);
        yield* until(() => other.ofType(BROWSER_LIVE_SERVER.REFUSED).length === 1);
        assert.deepEqual(inputs(commands), [], "another member's input never reaches the page");

        yield* own.push(KEY_A);
        yield* until(() => inputs(commands).length === 1);
        assert.deepEqual(own.ofType(BROWSER_LIVE_SERVER.REFUSED), []);
        assert.equal(inputs(commands)[0]?.sessionId, TARGET_SESSION);

        yield* own.leave;
        yield* other.leave;
        yield* Fiber.join(mine.fiber);
        yield* Fiber.join(theirs);
        assert.deepEqual(store.handedBack, [MEMBER], "the socket that moved it on hands it back");
      }),
  );

  it.effect(
    "a member's hand-back lets go of what they held after the input they sent, and later input never reaches the page",
    () =>
      Effect.gen(function* () {
        const { peer, browser, commands } = yield* liveBrowser();
        const panel = yield* scriptedViewer;
        const store = world(browser);

        const relay = Effect.scoped(
          relayBrowserTab(panel.viewer, ASK, reachedTab(undefined), store.deps),
        );

        const { fiber } = yield* started(peer, commands, relay);

        yield* panel.push({ type: BROWSER_LIVE_CLIENT.TAKE_OVER });
        yield* until(() => panel.ofType(BROWSER_LIVE_SERVER.DRIVER).at(-1)?.yours === true);
        yield* panel.push(KEY_A);
        yield* until(() => inputs(commands).length === 1);
        yield* panel.push({ type: BROWSER_LIVE_CLIENT.HAND_BACK });
        yield* panel.push(KEY_A);
        yield* until(() => commands.some((command) => command.method === LET_GO));

        assert.deepEqual(
          inputs(commands).map((command) => command.method),
          ["Input.dispatchKeyEvent", LET_GO],
        );

        yield* panel.leave;
        yield* Fiber.join(fiber);
      }),
  );

  it.effect(
    "casting a tab activates it before starting the screencast, and taking control activates it again",
    () =>
      Effect.gen(function* () {
        const { peer, browser, commands } = yield* liveBrowser();
        const panel = yield* scriptedViewer;
        const store = world(browser);

        const relay = Effect.scoped(
          relayBrowserTab(panel.viewer, ASK, reachedTab(undefined), store.deps),
        );

        const { fiber } = yield* started(peer, commands, relay);

        const activateAt = commands.findIndex(
          (command) => command.method === "Target.activateTarget",
        );

        const startAt = commands.findIndex((command) => command.method === "Page.startScreencast");

        expect(activateAt).toBeGreaterThanOrEqual(0);
        expect(activateAt).toBeLessThan(startAt);
        expect(commands[activateAt]?.params).toEqual({ targetId: TARGET });

        yield* panel.push({ type: BROWSER_LIVE_CLIENT.TAKE_OVER });
        yield* until(
          () =>
            commands.filter((command) => command.method === "Target.activateTarget").length === 2,
        );

        const activations = commands.filter(
          (command) => command.method === "Target.activateTarget",
        );

        expect(activations.map((command) => command.params)).toEqual([
          { targetId: TARGET },
          { targetId: TARGET },
        ]);

        yield* panel.leave;
        yield* Fiber.join(fiber);
      }),
  );

  it.effect("the desktop says to its viewers whether any window is open on it", () =>
    Effect.gen(function* () {
      const windowsChanged = (sessionId: string, empty: boolean) => ({
        method: DESKTOP_LIVE.WINDOWS_CHANGED,
        sessionId,
        params: { empty },
      });

      const { peer, browser, commands } = yield* liveBrowser({
        page: new Map([
          [
            "Page.startScreencast",
            {
              result: {},
              events: [
                windowsChanged("another-session", false),
                windowsChanged(TARGET_SESSION, true),
              ],
            },
          ],
        ]),
      });

      const panel = yield* scriptedViewer;
      const store = world(browser);

      const { fiber } = yield* started(
        peer,
        commands,
        Effect.scoped(relayBrowserTab(panel.viewer, ASK, reachedTab(undefined), store.deps)),
      );

      yield* until(() => panel.ofType(BROWSER_LIVE_SERVER.DESKTOP).length > 0);
      expect(panel.ofType(BROWSER_LIVE_SERVER.DESKTOP)).toEqual([
        { type: BROWSER_LIVE_SERVER.DESKTOP, empty: true },
      ]);

      yield* panel.leave;
      yield* Fiber.join(fiber);
    }),
  );

  it.effect(
    "viewport presets emulate tablet and phone device metrics, clear them for desktop, and refuse while another teammate drives",
    () =>
      Effect.gen(function* () {
        const { peer, browser, commands } = yield* liveBrowser();
        const own = yield* scriptedViewer;
        const other = yield* scriptedViewer;
        const store = world(browser);

        const mine = yield* started(
          peer,
          commands,
          Effect.scoped(relayBrowserTab(own.viewer, ASK, reachedTab(undefined), store.deps)),
        );

        const theirs = yield* Effect.forkChild(
          Effect.scoped(
            relayBrowserTab(
              other.viewer,
              { ...ASK, userId: "member-2" },
              reachedTab(undefined),
              store.deps,
            ),
          ),
        );

        yield* own.push({
          type: BROWSER_LIVE_CLIENT.VIEWPORT_PRESET,
          preset: BROWSER_VIEWPORT_PRESET.PHONE,
        });
        yield* until(() =>
          commands.some((command) => command.method === "Emulation.setDeviceMetricsOverride"),
        );

        yield* other.push({
          type: BROWSER_LIVE_CLIENT.VIEWPORT_PRESET,
          preset: BROWSER_VIEWPORT_PRESET.TABLET,
        });
        yield* until(() => other.ofType(BROWSER_LIVE_SERVER.REFUSED).length === 1);
        expect(other.ofType(BROWSER_LIVE_SERVER.REFUSED)[0]?.reason).toBe(
          BROWSER_LIVE_REFUSAL.HELD,
        );

        yield* own.push({
          type: BROWSER_LIVE_CLIENT.VIEWPORT_PRESET,
          preset: BROWSER_VIEWPORT_PRESET.TABLET,
        });
        yield* until(
          () =>
            commands.filter((command) => command.method === "Emulation.setDeviceMetricsOverride")
              .length === 2,
        );

        yield* own.push({
          type: BROWSER_LIVE_CLIENT.VIEWPORT_PRESET,
          preset: BROWSER_VIEWPORT_PRESET.DESKTOP,
        });
        yield* until(() =>
          commands.some((command) => command.method === "Emulation.clearDeviceMetricsOverride"),
        );

        yield* own.push({
          type: BROWSER_LIVE_CLIENT.VIEWPORT_PRESET,
          preset: BROWSER_VIEWPORT_PRESET.PHONE,
        });
        yield* until(
          () =>
            commands.filter((command) => command.method === "Emulation.setDeviceMetricsOverride")
              .length === 3,
        );

        yield* own.push({ type: BROWSER_LIVE_CLIENT.HAND_BACK });
        yield* until(() => commands.some((command) => command.method === LET_GO));

        const emulation = commands.filter((command) => command.method.startsWith("Emulation."));
        const phone = BROWSER_VIEWPORT_PRESET_SIZE[BROWSER_VIEWPORT_PRESET.PHONE];
        const tablet = BROWSER_VIEWPORT_PRESET_SIZE[BROWSER_VIEWPORT_PRESET.TABLET];

        expect(
          emulation.map((command) => ({ method: command.method, params: command.params })),
        ).toEqual([
          {
            method: "Emulation.setDeviceMetricsOverride",
            params: {
              width: phone.width,
              height: phone.height,
              deviceScaleFactor: 1,
              mobile: phone.mobile,
            },
          },
          {
            method: "Emulation.setDeviceMetricsOverride",
            params: {
              width: tablet.width,
              height: tablet.height,
              deviceScaleFactor: 1,
              mobile: tablet.mobile,
            },
          },
          {
            method: "Emulation.clearDeviceMetricsOverride",
            params: {},
          },
          {
            method: "Emulation.setDeviceMetricsOverride",
            params: {
              width: phone.width,
              height: phone.height,
              deviceScaleFactor: 1,
              mobile: phone.mobile,
            },
          },
          {
            method: "Emulation.clearDeviceMetricsOverride",
            params: {},
          },
        ]);

        yield* own.leave;
        yield* other.leave;
        yield* Fiber.join(mine.fiber);
        yield* Fiber.join(theirs);
      }),
  );
});
