// @vitest-environment jsdom

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { AgentBrowserTab } from "@repo/features/agent-browser-tab-wire";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_CLOSE_CODE,
  BROWSER_LIVE_CLOSE_REASON,
  BROWSER_LIVE_HISTORY,
  BROWSER_LIVE_REFUSAL,
  BROWSER_LIVE_SERVER,
  type BrowserLiveServerMessage,
} from "@repo/features/browser-live-wire";
import {
  BROWSER_TAB_OPEN_FAILURE,
  type TasksBrowserTabOpenParams,
} from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { COMMAND_KEY } from "@repo/settings/shortcuts";
import { experimentsOn } from "@repo/settings/testing";
import { cloudBrowserTab } from "@repo/ui/tab-strip-model";
import { serveEffectsOn } from "@repo/ui/testing/effect-services";
import type { WireBoundaryInput } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { Clock, Context, Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import { browserTabsQuery } from "../live-reads.js";
import { announcedAsAlert, mountAnnouncer } from "../testing/announcer.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { fakeAppPlatform } from "../testing/app-platform.js";
import {
  handHostReads,
  holdBrowserTabs,
  signedInAs,
  writeExperiments,
} from "../testing/app-state.js";
import { browserOwner } from "../testing/browser-owner.js";
import { installEditorLayout, writeInComposer } from "../testing/composer.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { restOn } from "../testing/hint-rest.js";
import { onPhone } from "../testing/phone-tab.js";
import { appStateQuery, selectAccount } from "../use-app-state.js";
import type { BrowserLiveListener } from "./cloud-browser-live.js";
import { CloudBrowserDraftPane, CloudBrowserPane } from "./cloud-browser-pane.js";
import {
  CLOUD_BROWSER_AGENT_RECENT,
  type CloudBrowserDraft,
  noteOpenedCloudTab,
  startCloudDraft,
  useCloudBrowserDrafts,
  useCloudBrowserTabs,
} from "./cloud-browser-tabs.js";
import { SIDE_PANEL_TABS } from "./task-tab-model.js";
import { type OpenTask, type SidePanelControl, useSidePanel } from "./use-side-panel.js";
import { WindowAccountContext, windowAccountOf } from "./window-account.js";

/**
 * The side panel's cloud Browser tabs: a tab opened here listed until the
 * host's held list names it; each drawn in the strip, kept chosen while the
 * list is on its way, and closed in this window alone; and one tab's pane, which waits quietly for the page, draws it once
 * a frame arrives, takes the tab over and hands it back, and steers it from
 * its bar; and a draft, which opens nothing until its bar's Enter. A
 * synthetic task and tab throughout, the live view over a fake door.
 */

/** The app, whose browser a tab is in, wearing a plain glyph. */
const APP_OWNER = browserOwner("Vespin");

/** An agent whose browser a draft opens in. */
const AGENT_ID = "0b5f8c1e-4d3a-4e6b-8f2c-9a1d7e3b5c40";

const TASK = "2e4a6c8e-0b1d-4f3a-8c5e-7a9b1c3d5e7f";
const TAB = "5a0e1f2b-3c4d-4e5f-9a6b-7c8d9e0f1a2b";
const OTHER_TAB = "6b1f2a3c-4d5e-4f6a-8b7c-9d0e1f2a3b4c";

const LISTED: AgentBrowserTab = {
  id: TAB,
  agentId: AGENT_ID,
  address: "https://example.com/sign-in",
  title: "Sign in",
  openedBy: { kind: "agent" },
  driver: null,
  createdAt: 1_000,
  lastActedAt: 2_000,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
});

/** Lets the window's reads, and the redraws they cause, land. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
}

type DrawResult = { rerender: (next: React.ReactElement) => void };

/** Draws an element on the test's Query client, as the window's root does. */
function draw(element: React.ReactElement): DrawResult {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  writeExperiments(experimentsOn(EXPERIMENT.DESCRIPTIONS));
  act(() => root.render(withQueryClient(element)));

  return { rerender: (next) => act(() => root.render(withQueryClient(next))) };
}

/** A task that has used every fixed tab. */
const USED: OpenTask = {
  id: TASK,
  holds: Object.fromEntries(SIDE_PANEL_TABS.map((tab) => [tab, true])),
};

test("a listed cloud Browser tab stands in the strip only once opened in this window, stays chosen while the list is on its way, and closes in this window alone", () => {
  let control: SidePanelControl | undefined;

  function Probe({ listed }: { listed: readonly string[] | undefined }) {
    control = useSidePanel(undefined, USED, [], [], [], [], undefined, listed);

    return null;
  }

  const current = () => {
    assert.ok(control);

    return control;
  };

  const browsers = () =>
    current().strip.filter((tab) => tab instanceof Object && "cloudBrowser" in tab);

  const panel = draw(createElement(Probe, { listed: [TAB, OTHER_TAB] }));
  assert.deepEqual(browsers(), [], "an agent's browser adds no tab by itself");

  act(() => current().onChoose(cloudBrowserTab(TAB)));
  assert.deepEqual(browsers(), [cloudBrowserTab(TAB)]);
  panel.rerender(createElement(Probe, { listed: undefined }));
  assert.deepEqual(current().tab, cloudBrowserTab(TAB), "kept while the list is read again");

  panel.rerender(createElement(Probe, { listed: [TAB, OTHER_TAB] }));
  act(() => current().onChoose(cloudBrowserTab(OTHER_TAB)));
  act(() => current().onClose(cloudBrowserTab(TAB)));
  assert.deepEqual(browsers(), [cloudBrowserTab(OTHER_TAB)]);
  assert.notDeepEqual(current().tab, cloudBrowserTab(TAB));

  panel.rerender(createElement(Probe, { listed: [] }));
  assert.equal(current().tab, undefined, "a tab the service no longer lists gives way");
});

test("a cloud Browser tab's pane spins while it waits for the page, draws it once a frame arrives, and takes the tab over and hands it back", async () => {
  const sent: unknown[] = [];
  let listener: BrowserLiveListener | undefined;
  fakeAppPlatform({
    openBrowserLive: (target, heard) => {
      assert.deepEqual(target, { agentId: AGENT_ID, tabId: TAB });
      listener = heard;

      return { send: (text) => sent.push(JSON.parse(text)), close: () => undefined };
    },
  });

  const say = async (message: BrowserLiveServerMessage) => {
    await act(async () => listener?.message(JSON.stringify(message)));
    await settle();
  };

  const press = async (name: string) => {
    const button = [...document.querySelectorAll("button")].find(
      (each) => each.textContent === name,
    );

    assert.ok(button, `a ${name} button`);
    await act(async () => button.click());
  };

  // What stands over the page, apart from the line under the bar saying who has the tab.
  const status = () =>
    document.querySelector('.cloud-browser-body [role="status"]')?.textContent ?? undefined;

  draw(
    createElement(CloudBrowserPane, {
      tab: LISTED,
      owner: APP_OWNER,
      shown: true,
      memberName: () => undefined,
    }),
  );
  await settle();
  assert.ok(listener, "the pane opened its view");
  // The window's own spinner stands while the page is on its way, its words for a screen reader alone.
  await vi.waitFor(() => assert.equal(status(), "Waiting for the page"));

  await say({
    type: BROWSER_LIVE_SERVER.FRAME,
    data: "/9j/AA==",
    pageWidth: 1280,
    pageHeight: 800,
  });
  assert.equal(status(), undefined);

  await press("Take over");
  await say({
    type: BROWSER_LIVE_SERVER.DRIVER,
    driver: { userId: "user-dean", heldUntil: 60_000 },
    yours: true,
  });
  assert.ok(document.body.textContent?.includes("You're driving"));
  await press("Hand back");

  assert.deepEqual(
    sent.filter(
      (message) =>
        message instanceof Object &&
        "type" in message &&
        message.type !== BROWSER_LIVE_CLIENT.VIEWPORT,
    ),
    [{ type: BROWSER_LIVE_CLIENT.TAKE_OVER }, { type: BROWSER_LIVE_CLIENT.HAND_BACK }],
  );
});

/** The element a pick answers in the tests below: a button, and its crop. */
const PICKED_BUTTON = {
  box: { x: 10, y: 40, width: 46, height: 15 },
  pageBox: { x: 20, y: 80, width: 92, height: 30 },
  tab: "page-1",
  ref: "e42",
  selector: "button.btn",
  role: "button",
  name: "Place order",
  tag: '<button class="btn">',
  text: "Place order",
  crop: "QUJD",
} as const;

/** Another element of the page, picked after the button. */
const PICKED_SUMMARY = {
  ...PICKED_BUTTON,
  ref: "e43",
  selector: "p.summary",
  role: "",
  name: "",
  tag: '<p class="summary">',
  text: "Ships in 3 days",
  crop: "REVG",
} as const;

/** The service's answer to a message it did not take. */
const UNTAKEN = { failure: AGENT_CALL_FAILURE.UNANSWERED };

type SentNotes = {
  text: string;
  attachments?: readonly { name: string; data: string }[];
  comment?: { title: string; words: string };
};

/** The button named `name` by its words or its label. */
function buttonNamed(name: string): HTMLButtonElement {
  const button = [...document.querySelectorAll("button")].find(
    (each) => each.textContent?.trim() === name || each.getAttribute("aria-label") === name,
  );

  return button ?? assert.fail(`a ${name} button`);
}

async function notingPane(answer: (payload: SentNotes) => Promise<WireBoundaryInput>) {
  installEditorLayout();
  const sent: { type: string }[] = [];
  let listener: BrowserLiveListener | undefined;
  fakeAppPlatform({
    openBrowserLive: (_target, heard) => {
      listener = heard;

      return { send: (text) => sent.push(JSON.parse(text)), close: () => undefined };
    },
  });
  fakeActPort({
    // SAFETY: the test hands back the wire's own answer.
    [ACT_KIND.AGENTS_MESSAGE]: (payload) => answer(payload) as never,
  });

  const say = async (message: BrowserLiveServerMessage) => {
    await act(async () => listener?.message(JSON.stringify(message)));
    await settle();
  };

  const press = async (name: string) => {
    const button = buttonNamed(name);
    await act(async () => button.click());
    await settle();
  };

  draw(
    createElement(CloudBrowserPane, {
      tab: LISTED,
      owner: browserOwner("Invite expiry"),
      shown: true,
      memberName: () => undefined,
    }),
  );
  await settle();
  await say({
    type: BROWSER_LIVE_SERVER.FRAME,
    data: "/9j/AA==",
    pageWidth: 1280,
    pageHeight: 800,
  });
  await press("Comment on the page");
  const canvas = document.querySelector("canvas");
  assert.ok(canvas);

  // Picks the button and holds a comment on it in the review, as `holds` names the press.
  // Picks `element`, opening a comment's card by it.
  const pick = async (element: typeof PICKED_BUTTON | typeof PICKED_SUMMARY = PICKED_BUTTON) => {
    act(() => {
      canvas.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    });
    await say({ type: BROWSER_LIVE_SERVER.PICKED, element });
  };

  const note = async (words: string, holds: string) => {
    await pick();

    // The card's editor stands once its bundle has loaded, a turn after the card opens.
    const field = await vi.waitFor(
      () =>
        document.querySelector<HTMLElement>('.composer-editor[aria-label="Add a comment"]') ??
        assert.fail("a comment's card opened by the element"),
    );

    writeInComposer(field, words);
    await press(holds);
  };

  return { sent, say, press, pick, note, canvas };
}

/** The agent's answer to a message it took. */
const TOOK = {
  agent: {
    id: AGENT_ID,
    taskId: TASK,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: null,
    createdAt: 1,
    status: AGENT_STATUS.RUNNING,
    turnId: null,
  },
};

/** Sends the review from its panel, opened from the Review press named `review`. */
async function sendReview(press: (name: string) => Promise<void>, review: string) {
  await press(review);
  await press("Send review");
}

test("a member comments on an element picked and holds it in a review, whose Send review sends the agent one message with the element's crop and the page it was picked on, drawn as their comment", async () => {
  const messages: SentNotes[] = [];

  const { sent, say, press, note, canvas } = await notingPane((payload) => {
    messages.push(payload);

    return Promise.resolve(TOOK);
  });

  act(() => {
    canvas.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
  });
  await say({
    type: BROWSER_LIVE_SERVER.INSPECTED,
    box: { x: 10, y: 40, width: 46, height: 15 },
    label: "button.btn · 92×30",
  });
  assert.ok(document.body.textContent?.includes("button.btn · 92×30"), "the element is outlined");
  await note("Make this the primary action", "Start a review");
  assert.deepEqual(
    sent.flatMap(({ type }) => (type === BROWSER_LIVE_CLIENT.VIEWPORT ? [] : [type])),
    [BROWSER_LIVE_CLIENT.INSPECT, BROWSER_LIVE_CLIENT.PICK],
    "picking takes nothing over",
  );
  // The agent moves the tab elsewhere before the review goes.
  await say({
    type: BROWSER_LIVE_SERVER.PAGE,
    address: "https://example.com/settings",
    title: "Settings",
    loading: false,
  });
  await sendReview(press, "Review, 1 pending comment");

  await vi.waitFor(() => assert.equal(messages.length, 1));
  assert.ok(messages[0]?.text.includes('1. "Make this the primary action"'));
  assert.ok(messages[0]?.text.includes('Page: "Sign in", https://example.com/sign-in'));
  assert.ok(!messages[0]?.text.includes("settings"), "the note keeps the page it was picked on");
  assert.ok(messages[0]?.text.includes('Element: button "Place order", button.btn'));
  assert.deepEqual(
    messages[0]?.attachments?.map(({ name, data }) => [name, data]),
    [["note-1-element.jpg", "QUJD"]],
  );
  assert.deepEqual(messages[0]?.comment, {
    title: "Sign in",
    words: '> button "Place order"\n\nMake this the primary action',
  });
  await vi.waitFor(() =>
    assert.equal(
      [...document.querySelectorAll("button")].some((each) =>
        each.getAttribute("aria-label")?.startsWith("Review, "),
      ),
      false,
      "the review emptied as it went",
    ),
  );
});

test("a note sent at once that did not land is sent again by Retry on the element it was written on, though another was picked since", async () => {
  const messages: SentNotes[] = [];

  const { press, pick, note } = await notingPane((payload) => {
    messages.push(payload);

    return Promise.resolve(messages.length === 1 ? UNTAKEN : TOOK);
  });

  await note("Make this the primary action", "Comment");
  await vi.waitFor(() => assert.equal(messages.length, 1));
  await pick(PICKED_SUMMARY);
  await vi.waitFor(() => buttonNamed("Retry"));
  await press("Retry");

  await vi.waitFor(() => assert.equal(messages.length, 2));
  assert.ok(messages[1]?.text.includes("button.btn"), messages[1]?.text);
  assert.ok(!messages[1]?.text.includes("p.summary"), "never on the element picked since");
  assert.deepEqual(
    messages[1]?.attachments?.map(({ data }) => data),
    ["QUJD"],
    "with the crop it was first sent with",
  );
});

test("a note the review cannot hold beside the rest stays in its card, its words kept, and says so", async () => {
  const { note } = await notingPane(() => Promise.resolve(TOOK));
  const long = "x".repeat(4_500);

  await note(long, "Start a review");
  await note(`${long} too`, "Add to review");

  const field = document.querySelector<HTMLElement>('.composer-editor[aria-label="Add a comment"]');
  assert.ok(field?.textContent?.endsWith("too"), "the words stand in the card still");
  assert.ok(document.body.textContent?.includes("Your review fills one message"));
  buttonNamed("Review, 1 pending comment");
});

test("a review whose send did not land keeps its summary, and Retry sends it with the notes", async () => {
  const messages: SentNotes[] = [];

  const { press, note } = await notingPane((payload) => {
    messages.push(payload);

    return Promise.resolve(messages.length === 1 ? UNTAKEN : TOOK);
  });

  await note("Make this the primary action", "Start a review");
  await press("Review, 1 pending comment");
  const panel = document.querySelector<HTMLElement>('[role="dialog"]');
  assert.ok(panel, "Review opens its panel");

  // The summary's editor stands once its bundle has loaded, a turn after the panel opens.
  const summary = await vi.waitFor(
    () =>
      panel.querySelector<TiptapEditorHTMLElement>(
        `${EDITOR_ROOT_SELECTOR}[aria-label="Review comment"]`,
      )?.editor ?? assert.fail("the panel takes a summary"),
  );

  act(() => {
    summary.commands.setContent("Ship it once these are in.", { contentType: "markdown" });
  });
  await press("Send review");
  await vi.waitFor(() => buttonNamed("Retry"));
  await press("Retry");

  await vi.waitFor(() => assert.equal(messages.length, 2));
  assert.ok(messages[1]?.text.startsWith("Ship it once these are in."), messages[1]?.text);
});

test("a note held while the review before it is being sent stays held once it goes", async () => {
  let took: (answer: WireBoundaryInput) => void = () => undefined;
  const messages: SentNotes[] = [];

  const { press, note } = await notingPane((payload) => {
    messages.push(payload);

    return new Promise((resolve) => {
      took = resolve;
    });
  });

  await note("Make this the primary action", "Start a review");
  await sendReview(press, "Review, 1 pending comment");
  await note("And this one too", "Add to review");
  await act(async () => took(TOOK));
  await settle();

  assert.equal(messages.length, 1);
  assert.ok(!messages[0]?.text.includes("And this one too"));
  buttonNamed("Review, 1 pending comment");
});

test("a pane's view closes while its window's page is hidden, and a new one opens once it is shown again", async () => {
  const sockets: { closed: boolean }[] = [];
  fakeAppPlatform({
    openBrowserLive: () => {
      const socket = { closed: false };
      sockets.push(socket);

      return {
        send: () => undefined,
        close: () => {
          socket.closed = true;
        },
      };
    },
  });

  const turn = async (visibility: DocumentVisibilityState) => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(visibility);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await settle();
  };

  try {
    draw(
      createElement(CloudBrowserPane, {
        tab: LISTED,
        owner: APP_OWNER,
        shown: true,
        memberName: () => undefined,
      }),
    );
    await settle();
    assert.deepEqual(sockets, [{ closed: false }], "the pane opened its view");

    await turn("hidden");
    assert.deepEqual(sockets, [{ closed: true }], "a hidden window holds no socket");

    await turn("visible");
    assert.deepEqual(sockets, [{ closed: true }, { closed: false }], "shown again, a new view");
  } finally {
    vi.restoreAllMocks();
  }
});

it.effect(
  "a visible pane nobody touches stays live past the relay's idle bound, saying it is watching each minute on the one socket",
  () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const sent: { readonly type: string }[] = [];
      const closed: boolean[] = [];
      fakeAppPlatform({
        openBrowserLive: () => {
          closed.push(false);

          return {
            send: (text) => sent.push(JSON.parse(text)),
            close: () => {
              closed[closed.length - 1] = true;
            },
          };
        },
      });
      const container = document.createElement("div");
      document.body.append(container);
      const root = createRoot(container);
      roots.push(root);
      serveEffectsOn(Context.make(Clock.Clock, clock));
      act(() =>
        root.render(
          withQueryClient(
            createElement(CloudBrowserPane, {
              tab: LISTED,
              owner: APP_OWNER,
              shown: true,
              memberName: () => undefined,
            }),
          ),
        ),
      );
      const landed = Effect.promise(settle);
      yield* landed;

      for (let minute = 0; minute < 6; minute += 1) {
        yield* TestClock.adjust(Duration.minutes(1));
        yield* landed;
      }

      assert.deepEqual(closed, [false], "one socket, still open");
      assert.equal(
        sent.filter((message) => message.type === BROWSER_LIVE_CLIENT.WATCHING).length,
        6,
        "watching said each minute, past the relay's five idle minutes",
      );
    }),
);

test("while the member drives, a paste reaches the page as text, Control-V and ⌘V leave the paste to the window, and the wheel scrolls the page alone", async () => {
  const sent: { type: string }[] = [];
  let listener: BrowserLiveListener | undefined;
  fakeAppPlatform({
    openBrowserLive: (_target, heard) => {
      listener = heard;

      return { send: (text) => sent.push(JSON.parse(text)), close: () => undefined };
    },
  });
  draw(
    createElement(CloudBrowserPane, {
      tab: LISTED,
      owner: APP_OWNER,
      shown: true,
      memberName: () => undefined,
    }),
  );
  await settle();
  const canvas = document.querySelector("canvas");
  assert.ok(canvas);

  const wheel = () => {
    const event = new WheelEvent("wheel", { deltaY: 40, bubbles: true, cancelable: true });
    canvas.dispatchEvent(event);

    return event.defaultPrevented;
  };

  assert.equal(wheel(), false, "watching, the wheel is the panel's");

  await act(async () =>
    listener?.message(
      JSON.stringify({
        type: BROWSER_LIVE_SERVER.DRIVER,
        driver: { userId: "user-dean", heldUntil: 60_000 },
        yours: true,
      }),
    ),
  );
  await settle();

  const keyDown = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    act(() => {
      canvas.dispatchEvent(event);
    });

    return event.defaultPrevented;
  };

  assert.equal(keyDown({ key: "v", code: "KeyV", ctrlKey: true }), false);
  assert.equal(keyDown({ key: "v", code: "KeyV", metaKey: true }), false);
  const paste = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(paste, { clipboardData: { getData: () => "hello" } });
  act(() => {
    canvas.dispatchEvent(paste);
  });
  assert.equal(wheel(), true, "driving, the wheel is the page's alone");

  assert.deepEqual(
    sent.filter(
      (message) =>
        message.type === BROWSER_LIVE_CLIENT.KEY || message.type === BROWSER_LIVE_CLIENT.TEXT,
    ),
    [{ type: BROWSER_LIVE_CLIENT.TEXT, text: "hello" }],
  );
});

test("off a Mac, while the member drives, a Ctrl chord the window has a command for goes to the page, and the window never hears it", async () => {
  const sent: { type: string; key?: string }[] = [];
  let listener: BrowserLiveListener | undefined;
  fakeAppPlatform({
    commandKey: COMMAND_KEY.CONTROL,
    openBrowserLive: (_target, heard) => {
      listener = heard;

      return { send: (text) => sent.push(JSON.parse(text)), close: () => undefined };
    },
  });
  draw(
    createElement(CloudBrowserPane, {
      tab: LISTED,
      owner: APP_OWNER,
      shown: true,
      memberName: () => undefined,
    }),
  );
  await settle();
  await act(async () =>
    listener?.message(
      JSON.stringify({
        type: BROWSER_LIVE_SERVER.DRIVER,
        driver: { userId: "user-dean", heldUntil: 60_000 },
        yours: true,
      }),
    ),
  );
  await settle();
  const canvas = document.querySelector("canvas");
  assert.ok(canvas);
  const heard: KeyboardEvent[] = [];
  const hear = (event: KeyboardEvent) => heard.push(event);
  window.addEventListener("keydown", hear);
  act(() => {
    canvas.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "b",
        code: "KeyB",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  window.removeEventListener("keydown", hear);

  assert.deepEqual(
    sent.flatMap((message) => (message.type === BROWSER_LIVE_CLIENT.KEY ? [message.key] : [])),
    ["b"],
  );
  assert.deepEqual(heard, [], "the window's keymap yields the press, so the sidebar stays put");
});

test("a tab the member opened here is listed before the service lists it, and let go once it does", async () => {
  const opened: AgentBrowserTab = {
    ...LISTED,
    id: OTHER_TAB,
    openedBy: { kind: "member", userId: "user-dean" },
    driver: { userId: "user-dean", heldUntil: 60_000 },
  };

  const lay = holdBrowserTabs(handHostReads({}).deliverBrowserTabs, () => [LISTED]);
  let read: readonly AgentBrowserTab[] | undefined;
  let listed: readonly AgentBrowserTab[] | undefined;

  function Probe() {
    read = useCloudBrowserTabs({ taskId: TASK }, true);
    listed = useQuery({ ...browserTabsQuery({ taskId: TASK }), enabled: false }).data;

    return null;
  }

  noteOpenedCloudTab(undefined, { taskId: TASK }, opened);
  draw(createElement(Probe));
  await settle();
  await vi.waitFor(() =>
    assert.deepEqual(
      read?.map((tab) => tab.id),
      [TAB, OTHER_TAB],
      "listed beside what the service listed, before it lists it",
    ),
  );

  // The service lists it, and later its agent's browser closes it: it goes, as any listed tab would.
  act(() => lay({ taskId: TASK }, [LISTED, opened]));
  // Note that each list reaches the tabs' query one notify tick later, so the one listing the tab lands before the next.
  await vi.waitFor(() => assert.equal(listed?.length, 2));
  act(() => lay({ taskId: TASK }, [LISTED]));
  await settle();
  await vi.waitFor(() =>
    assert.deepEqual(
      read?.map((tab) => tab.id),
      [TAB],
    ),
  );
});

test("a tab opened and a draft started under one account stand for that account alone, and stand again once it signs in again", async () => {
  const opened: AgentBrowserTab = { ...LISTED, id: OTHER_TAB };
  holdBrowserTabs(handHostReads({}).deliverBrowserTabs, () => [LISTED]);
  let read: readonly AgentBrowserTab[] | undefined;
  let drafts: readonly CloudBrowserDraft[] = [];

  function Probe() {
    read = useCloudBrowserTabs({ taskId: TASK }, true);
    drafts = useCloudBrowserDrafts({ taskId: TASK }, true);

    return null;
  }

  const signedIn = (account: string) =>
    createElement(WindowAccountContext.Provider, { value: account }, createElement(Probe));

  noteOpenedCloudTab("ada", { taskId: TASK }, opened);
  const draft = startCloudDraft("ada", { taskId: TASK }, LISTED.agentId);
  const panel = draw(signedIn("ada"));
  await settle();
  await vi.waitFor(() =>
    assert.deepEqual(
      read?.map((tab) => tab.id),
      [TAB, OTHER_TAB],
    ),
  );

  panel.rerender(signedIn("grace"));
  await settle();
  assert.deepEqual(
    read?.map((tab) => tab.id),
    [TAB],
    "the service's list alone",
  );
  assert.deepEqual(drafts, []);

  panel.rerender(signedIn("ada"));
  await settle();
  assert.deepEqual(
    read?.map((tab) => tab.id),
    [TAB, OTHER_TAB],
  );
  assert.deepEqual(drafts, [draft]);
});

/** The bar's address field. */
function addressField(): HTMLInputElement {
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Address"]');
  assert.ok(field, "the bar's address");

  return field;
}

/** Types `value` into the bar's address as the page would hand it to React. */
function typeAddress(value: string): void {
  const field = addressField();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Presses Enter in the bar's address, which submits its form. */
async function pressEnter(): Promise<void> {
  await act(async () => addressField().form?.requestSubmit());
  await settle();
}

/** Hands what it draws the account the window's document signs in, as the window's root hands it. */
function SignedInHere({ children }: { children: React.ReactNode }): React.ReactElement {
  const account = useQuery({ ...appStateQuery, select: selectAccount }).data;

  return createElement(
    WindowAccountContext.Provider,
    { value: windowAccountOf(account) },
    children,
  );
}

/** `element` drawn under the account the window's document signs in. */
function signedInHere(element: React.ReactElement): React.ReactElement {
  return createElement(SignedInHere, null, element);
}

test("a draft's open that answers once another account signed in chooses nothing on its panel, the tab and the draft's end the first account's", async () => {
  let answer: (tab: AgentBrowserTab) => void = () => undefined;
  fakeActPort({
    [ACT_KIND.TASKS_BROWSER_TAB_OPEN]: () =>
      new Promise((resolve) => {
        // SAFETY: the test hands back the wire's own answer, a tab.
        answer = (tab) => resolve({ tab } as never);
      }),
  });
  holdBrowserTabs(handHostReads({}).deliverBrowserTabs, () => []);
  const read = new Map<string, readonly string[] | undefined>();
  const drafts = new Map<string, readonly CloudBrowserDraft[]>();

  function Probe({ account }: { account: string }) {
    read.set(
      account,
      useCloudBrowserTabs({ taskId: TASK }, true)?.map((tab) => tab.id),
    );
    drafts.set(account, useCloudBrowserDrafts({ taskId: TASK }, true));

    return null;
  }

  const draft = startCloudDraft("account-ada", { taskId: TASK }, AGENT_ID);
  const handed: AgentBrowserTab[] = [];
  draw(
    createElement(
      "div",
      null,
      createElement(
        WindowAccountContext.Provider,
        { value: "account-ada", key: "account-ada" },
        createElement(CloudBrowserDraftPane, {
          place: { taskId: TASK },
          draft,
          owner: browserOwner("Invite expiry"),
          onOpened: (tab) => handed.push(tab),
          onDiscard: () => undefined,
        }),
        createElement(Probe, { account: "account-ada" }),
      ),
      createElement(
        WindowAccountContext.Provider,
        { value: "account-grace", key: "account-grace" },
        createElement(Probe, { account: "account-grace" }),
      ),
    ),
  );
  writeAppState(signedInAs({ id: "account-ada", email: "ada@example.com", name: "Ada" }));
  await settle();
  typeAddress("localhost:3000");
  await pressEnter();

  writeAppState(signedInAs({ id: "account-grace", email: "grace@example.com", name: "Grace" }));
  await act(async () => answer({ ...LISTED, id: OTHER_TAB }));
  await settle();

  assert.deepEqual(handed, []);
  assert.deepEqual(read.get("account-ada"), [OTHER_TAB], "the tab is the first account's");
  assert.deepEqual(drafts.get("account-ada"), [], "its draft let go for the tab");
  assert.notDeepEqual(read.get("account-grace"), [OTHER_TAB], "and no other account's");
});

test("a draft opens nothing until its bar's Enter, then opens the tab in its agent's browser and hands it on; a refusal stays as a failure note over the kept address", async () => {
  mountAnnouncer();
  const asked: TasksBrowserTabOpenParams[] = [];
  let answer: WireBoundaryInput = { failure: BROWSER_TAB_OPEN_FAILURE.NOT_READY };
  fakeActPort({
    [ACT_KIND.TASKS_BROWSER_TAB_OPEN]: (payload) => {
      asked.push(payload);

      // SAFETY: the test hands back the wire's own answer, a tab or a failure.
      return Promise.resolve(answer as never);
    },
  });
  const handed: AgentBrowserTab[] = [];
  let discarded = 0;
  const owner = browserOwner("Invite expiry");
  draw(
    signedInHere(
      createElement(CloudBrowserDraftPane, {
        place: { taskId: TASK },
        draft: { id: "draft-1", agentId: AGENT_ID },
        owner,
        onOpened: (tab) => handed.push(tab),
        onDiscard: () => {
          discarded += 1;
        },
      }),
    ),
  );
  await settle();
  assert.equal(document.activeElement, addressField(), "the bar's address is focused");
  assert.ok(
    document.body.textContent?.includes("Type an address to open it in Invite expiry's browser."),
    "the draft says whose browser it opens in",
  );

  typeAddress("localhost:3000");
  await settle();
  assert.deepEqual(asked, [], "typing opens nothing");

  await pressEnter();
  assert.deepEqual(asked, [{ agentId: AGENT_ID, address: "http://localhost:3000/" }]);
  // Note that the refusal is drawn once the open's mutation hears it, a few steps after the press.
  await vi.waitFor(() =>
    assert.equal(
      document.querySelector(".cloud-browser-standing [role='alert']")?.textContent,
      "Invite expiry hasn't opened its sandbox yet. Try again once it has started working.",
      "a refusal is an alert, said once",
    ),
  );
  assert.equal(announcedAsAlert(), "", "the window's own alert does not say it again");
  assert.ok(
    document
      .querySelector(".cloud-browser-standing .ui-failure-note")
      ?.textContent?.includes("hasn't opened its sandbox"),
    "a refusal is said under the bar as a failure note",
  );
  assert.equal(
    addressField().value,
    "localhost:3000",
    "the refused address stays for Enter to retry",
  );
  assert.deepEqual(handed, []);

  const opened: AgentBrowserTab = {
    ...LISTED,
    agentId: AGENT_ID,
    address: "http://localhost:3000/",
    openedBy: { kind: "member", userId: "user-dean" },
  };

  answer = { tab: opened };
  await pressEnter();
  assert.deepEqual(handed, [opened]);
  assert.equal(discarded, 0);
});

test("in a draft, Escape clears the typed address first and discards the draft only on an empty field", async () => {
  fakeActPort({});
  let discarded = 0;
  draw(
    createElement(CloudBrowserDraftPane, {
      place: { taskId: TASK },
      draft: { id: "draft-1", agentId: AGENT_ID },
      owner: browserOwner("Invite expiry"),
      onOpened: () => undefined,
      onDiscard: () => {
        discarded += 1;
      },
    }),
  );
  await settle();

  const pressEscape = () =>
    act(async () =>
      addressField().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );

  typeAddress("localhost:3000");
  await settle();
  await pressEscape();
  assert.equal(addressField().value, "", "the first Escape clears the words");
  assert.equal(discarded, 0, "the draft stands while there were words to clear");

  await pressEscape();
  assert.equal(discarded, 1, "Escape on an empty field discards the draft");
});

test("a live tab's bar opens a typed address and steps back, forward, and reload over the live view, and says so where another member holds the tab", async () => {
  const sent: { type: string }[] = [];
  let listener: BrowserLiveListener | undefined;
  fakeAppPlatform({
    openBrowserLive: (_target, heard) => {
      listener = heard;

      return { send: (text) => sent.push(JSON.parse(text)), close: () => undefined };
    },
  });

  const say = async (message: BrowserLiveServerMessage) => {
    await act(async () => listener?.message(JSON.stringify(message)));
    await settle();
  };

  const press = async (label: string) => {
    const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    assert.ok(button, `a ${label} step`);
    await act(async () => button.click());
  };

  draw(
    createElement(CloudBrowserPane, {
      tab: LISTED,
      owner: APP_OWNER,
      shown: true,
      memberName: (userId) => (userId === "user-ada" ? "Ada" : undefined),
    }),
  );
  await settle();
  await say({ type: BROWSER_LIVE_SERVER.DRIVER, driver: null, yours: false });

  typeAddress("example.com/pricing");
  await pressEnter();
  await press("Back");
  await press("Forward");
  await press("Reload");

  assert.deepEqual(
    sent.filter((message) => message.type !== BROWSER_LIVE_CLIENT.VIEWPORT),
    [
      { type: BROWSER_LIVE_CLIENT.NAVIGATE, address: "https://example.com/pricing" },
      { type: BROWSER_LIVE_CLIENT.HISTORY, step: BROWSER_LIVE_HISTORY.BACK },
      { type: BROWSER_LIVE_CLIENT.HISTORY, step: BROWSER_LIVE_HISTORY.FORWARD },
      { type: BROWSER_LIVE_CLIENT.HISTORY, step: BROWSER_LIVE_HISTORY.RELOAD },
    ],
    "the bar steers the page without a Take over pressed first",
  );

  await say({
    type: BROWSER_LIVE_SERVER.DRIVER,
    driver: { userId: "user-ada", heldUntil: 60_000 },
    yours: false,
  });
  await say({ type: BROWSER_LIVE_SERVER.REFUSED, reason: BROWSER_LIVE_REFUSAL.HELD });
  assert.ok(
    document.body.textContent?.includes("Ada is driving this tab. Wait until they hand it back."),
  );
});

test("a bar's steps say why they are off while the tab is not live, reachable by the keyboard, and are named plainly once it is", async () => {
  let listener: BrowserLiveListener | undefined;
  fakeAppPlatform({
    openBrowserLive: (_target, heard) => {
      listener = heard;

      return { send: () => undefined, close: () => undefined };
    },
  });
  draw(
    createElement(CloudBrowserPane, {
      tab: LISTED,
      owner: APP_OWNER,
      shown: true,
      memberName: () => undefined,
    }),
  );
  await settle();

  const back = () =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Back"]') ?? assert.fail("Back");

  const hint = () => document.querySelector('[role="tooltip"]')?.textContent;

  assert.equal(back().disabled, false, "an unavailable step stays in the tab order");
  assert.equal(back().getAttribute("aria-disabled"), "true");
  restOn(back());
  assert.equal(hint(), "Back: the browser is not live yet");

  await act(async () =>
    listener?.message(
      JSON.stringify({ type: BROWSER_LIVE_SERVER.DRIVER, driver: null, yours: false }),
    ),
  );
  await settle();
  assert.equal(back().getAttribute("aria-disabled"), null);
  act(() => back().dispatchEvent(new MouseEvent("pointerout", { bubbles: true })));
  restOn(back());
  assert.equal(hint(), "Back");

  // A view the relay closed as idle needs Watch again, which is not a wait.
  act(() => back().dispatchEvent(new MouseEvent("pointerout", { bubbles: true })));
  await act(async () => listener?.closed(BROWSER_LIVE_CLOSE_CODE[BROWSER_LIVE_CLOSE_REASON.IDLE]));
  await settle();
  restOn(back());
  assert.equal(hint(), "Back: watch again to use it");
});

test("plain words typed in a cloud tab's bar search the web, in a draft and on a live tab alike", async () => {
  const asked: TasksBrowserTabOpenParams[] = [];
  fakeActPort({
    [ACT_KIND.TASKS_BROWSER_TAB_OPEN]: (payload) => {
      asked.push(payload);

      return Promise.resolve({ failure: BROWSER_TAB_OPEN_FAILURE.UNANSWERED });
    },
  });
  const sent: { type: string }[] = [];
  let listener: BrowserLiveListener | undefined;
  fakeAppPlatform({
    openBrowserLive: (_target, heard) => {
      listener = heard;

      return { send: (text) => sent.push(JSON.parse(text)), close: () => undefined };
    },
  });
  const search = "https://www.google.com/search?q=acme%20pricing";

  const draft = draw(
    createElement(CloudBrowserDraftPane, {
      place: { taskId: TASK },
      draft: { id: "draft-1", agentId: AGENT_ID },
      owner: browserOwner("Invite emails"),
      onOpened: () => undefined,
      onDiscard: () => undefined,
    }),
  );

  await settle();
  assert.ok(
    document.body.textContent?.includes("Invite emails' browser"),
    "a name ending in an s takes the apostrophe alone",
  );
  typeAddress("acme pricing");
  await pressEnter();
  assert.deepEqual(asked, [{ agentId: AGENT_ID, address: search }]);

  draft.rerender(
    createElement(CloudBrowserPane, {
      tab: LISTED,
      owner: APP_OWNER,
      shown: true,
      memberName: () => undefined,
    }),
  );
  await settle();
  await act(async () =>
    listener?.message(
      JSON.stringify({ type: BROWSER_LIVE_SERVER.DRIVER, driver: null, yours: false }),
    ),
  );
  await settle();
  typeAddress("acme pricing");
  await pressEnter();
  assert.deepEqual(
    sent.filter((message) => message.type === BROWSER_LIVE_CLIENT.NAVIGATE),
    [{ type: BROWSER_LIVE_CLIENT.NAVIGATE, address: search }],
  );
});

test("on a phone a Browser tab's bar keeps its address alone, the task's header's ⋯ offering its Back, Forward, and Reload, dimmed where the page cannot step", async () => {
  fakeActPort({});

  const { element, handed } = onPhone(
    createElement(CloudBrowserDraftPane, {
      place: { taskId: TASK },
      draft: { id: "draft-1", agentId: AGENT_ID },
      owner: browserOwner("Invite expiry"),
      onOpened: () => undefined,
      onDiscard: () => undefined,
    }),
  );

  draw(element);
  await settle();

  assert.ok(addressField(), "the address stands as the page's own field");
  assert.deepEqual(
    [...document.querySelectorAll(".cloud-browser-bar button")].flatMap((button) => {
      const label = button.getAttribute("aria-label");

      return label === "Back" || label === "Forward" || label === "Reload" ? [label] : [];
    }),
    [],
  );
  assert.deepEqual(handed.labels(), ["Back", "Forward", "Reload"]);
  assert.deepEqual(handed.item("Reload"), { disabled: true, detail: "no page is open yet" });
});

it.effect(
  "a tab says its agent is using it while the agent acted lately, and stops saying so once the recent span passes with nothing else redrawing the bar",
  () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      fakeAppPlatform({
        openBrowserLive: () => ({ send: () => undefined, close: () => undefined }),
      });
      const container = document.createElement("div");
      document.body.append(container);
      const root = createRoot(container);
      roots.push(root);
      serveEffectsOn(Context.make(Clock.Clock, clock));
      act(() =>
        root.render(
          withQueryClient(
            createElement(CloudBrowserPane, {
              tab: { ...LISTED, lastActedAt: 0 },
              owner: browserOwner("Ada"),
              shown: true,
              memberName: () => undefined,
            }),
          ),
        ),
      );
      const says = () => document.body.textContent?.includes("Ada is using this tab") === true;
      const landed = Effect.promise(settle);

      yield* landed;
      assert.equal(says(), true, "said while the agent just acted");

      yield* TestClock.adjust(Duration.subtract(CLOUD_BROWSER_AGENT_RECENT, Duration.millis(1)));
      yield* landed;
      assert.equal(says(), true, "still said a moment before the span ends");

      yield* TestClock.adjust(Duration.millis(1));
      yield* landed;
      assert.equal(says(), false, "gone once the span passes, unprompted");
    }),
);
