import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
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
  type BrowserLiveClientMessage,
} from "@repo/features/browser-live-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { type Cause, Effect, Fiber, Option, Queue, Stream } from "effect";
import { agentBrowserOver } from "../agents/browser/agent-browser.js";
import type { RelayFrame } from "../terminal/relay.js";
import {
  FAKE_IMAGE,
  type FakeCdpAnswer,
  type FakeCdpCommand,
  type FakeCdpPeer,
  fakeBridgePty,
  fakeCdpPeer,
  fakeSandboxApi,
} from "../testing/agent-browser-fake.js";
import { type BrowserLiveDependencies, type BrowserLiveViewer, relayBrowserTab } from "./relay.js";

/**
 * One live view of one tab, over a fake Chromium behind the real browser
 * service and a store the scenario keeps, on the test clock: the tab's
 * frames reach the panel and are acknowledged no faster than the cap, its
 * page state follows, input is refused until the member takes the tab
 * over and reaches the page mapped onto it after, any socket of the member
 * whose takeover stands drives it, a member who does not control the agent
 * cannot take it, and a close hands the tab back. A tab the browser no longer holds, or
 * the store no longer lists, closes as gone; an agent with no sandbox yet
 * as not opened; and a panel that sends nothing as idle.
 */

const SESSION = "wrun_live_fixture";
const TARGET = "page-live";
const TARGET_SESSION = "target-session-1";
const MEMBER = "member-1";
const TASK = "0f9e8d7c-6b5a-4f3e-8d2c-1b0a9f8e7d6c";

const ASK = {
  userId: MEMBER,
  place: { agentId: "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d" },
  tabId: "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d",
};

const CONVERSATION = "conversation-agent";

/** The tab as the store reads it, a coding agent's on the deployment's GitHub App unless another agent is named. */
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

/** The panel's socket as a test drives it: messages pushed in, and what the relay sent and how it closed, kept. */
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

/** A Chromium holding the tab, answering the live view's own commands, and every command it was sent, kept. */
function liveBrowser(
  options: {
    readonly pages?: readonly { targetId: string; url: string; title: string }[];
    /** Whether the browser never answers a mouse event, as one stuck behind a slow page. */
    readonly mouseHangs?: boolean;
    /** What the page answers a pick's reads with, by method. */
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
    const browser = agentBrowserOver(sandbox.api, fakeBridgePty(peer), FAKE_IMAGE);

    return { peer, browser, commands };
  });
}

/** The store as the scenario has it: one tab, and its takeover kept on the store's own terms. */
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
    /** Moves the tab onto the target given, as a browser that started afresh reopens it. */
    reopenAs: (targetId: string) => {
      if (row !== undefined) row = { ...row, tab: { ...row.tab, targetId } };
    },
  };
}

/** Lets every fiber the last step woke, the fake PTY's readers among them, run until the condition holds. */
function until(condition: () => boolean) {
  return Effect.gen(function* () {
    for (let step = 0; step < 500 && !condition(); step += 1) yield* Effect.yieldNow;
    assert.ok(condition(), "the relay reached the state the test waits on");
  });
}

const inputs = (commands: readonly FakeCdpCommand[]) =>
  commands.filter((command) => command.method.startsWith("Input."));

/** The relay running for one panel over the browser and store given, once its screencast has started. */
function started(peer: FakeCdpPeer, commands: readonly FakeCdpCommand[], run: Effect.Effect<void>) {
  return Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(run);
    yield* until(() => commands.some((command) => command.method === "Page.startScreencast"));

    return { fiber, peer };
  });
}

const CLICK = {
  type: BROWSER_LIVE_CLIENT.MOUSE,
  action: BROWSER_LIVE_MOUSE_ACTION.DOWN,
  x: 320,
  y: 100,
  button: BROWSER_LIVE_MOUSE_BUTTON.LEFT,
  buttons: 1,
  clickCount: 1,
  modifiers: 0,
} as const;

it.effect("a member who does not control the agent cannot take its tab over", () =>
  Effect.gen(function* () {
    const { peer, browser, commands } = yield* liveBrowser();
    const panel = yield* scriptedViewer;

    const ownToken = reachedTab({
      id: "agent-1",
      userId: "starter-1",
      githubAccess: GITHUB_ACCESS.TOKEN,
    });

    const store = world(browser, { reached: ownToken });

    const { fiber } = yield* started(
      peer,
      commands,
      Effect.scoped(relayBrowserTab(panel.viewer, ASK, ownToken, store.deps)),
    );

    yield* panel.push({ type: BROWSER_LIVE_CLIENT.TAKE_OVER });
    yield* panel.push(CLICK);
    yield* panel.push({ type: BROWSER_LIVE_CLIENT.PICK, x: 10, y: 10 });
    yield* until(() => panel.ofType(BROWSER_LIVE_SERVER.REFUSED).length === 3);

    assert.deepEqual(
      panel.ofType(BROWSER_LIVE_SERVER.REFUSED).map((message) => message.reason),
      [
        BROWSER_LIVE_REFUSAL.NOT_PERMITTED,
        BROWSER_LIVE_REFUSAL.NOT_DRIVING,
        BROWSER_LIVE_REFUSAL.NOT_PERMITTED,
      ],
    );
    assert.deepEqual(inputs(commands), []);
    assert.deepEqual(panel.ofType(BROWSER_LIVE_SERVER.PICKED), [], "nothing of the page was read");
    yield* panel.leave;
    yield* Fiber.join(fiber);
  }),
);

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

/** The tab as the store reads it while the member given holds a takeover until the instant given. */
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
  "a member who holds the takeover but no longer controls the agent is not told it is theirs, and is refused",
  () =>
    Effect.gen(function* () {
      const { peer, browser, commands } = yield* liveBrowser();
      const panel = yield* scriptedViewer;
      const ownToken = { id: "agent-1", userId: "starter-1", githubAccess: GITHUB_ACCESS.TOKEN };
      const driven = drivenTab(MEMBER, AN_HOUR_IN, ownToken);
      const store = world(browser, { reached: driven });

      const { fiber } = yield* started(
        peer,
        commands,
        Effect.scoped(relayBrowserTab(panel.viewer, ASK, driven, store.deps)),
      );

      yield* until(() => panel.ofType(BROWSER_LIVE_SERVER.DRIVER).length > 0);
      assert.equal(panel.ofType(BROWSER_LIVE_SERVER.DRIVER).at(-1)?.yours, false);

      yield* panel.push(KEY_A);
      yield* until(() => panel.ofType(BROWSER_LIVE_SERVER.REFUSED).length === 1);
      assert.deepEqual(inputs(commands), []);
      yield* panel.leave;
      yield* Fiber.join(fiber);
    }),
);
