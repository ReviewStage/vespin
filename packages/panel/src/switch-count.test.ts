// @vitest-environment jsdom

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { PRODUCT_PLATFORM, productEventFromWire } from "@repo/features/analytics";
import { LIVE_READ } from "@repo/features/live-wire";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import type { AppStateDelivery } from "@repo/host/app-state";
import { QueryClient } from "@tanstack/react-query";
import app, { type CaptureResult } from "posthog-js/dist/module.no-external";
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type SessionReplay, sessionReplay } from "./session-replay.js";
import { fakeAppBridge } from "./testing/app-bridge.js";
import { handState, stateWith } from "./testing/app-state.js";
import { drawAppWindow, layAppState, letAppWindowGo, settleWindow } from "./testing/app-window.js";
import { testQueryClientNow } from "./testing/copy-feedback.js";
import { installScrollIntoView } from "./testing/scroll-into-view.js";
import { followAppState } from "./use-app-state.js";

vi.hoisted(() => {
  globalThis.fetch = async () => Response.json({ flags: {} });
});

const workspace = (name: string) => ({
  id: `workspace-${name.toLowerCase()}`,
  name,
  slug: name.toLowerCase(),
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
});

const TASKS = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  listed: true,
  workspacesStatus: TASKS_READ.READY,
  workspaces: [workspace("Acme"), workspace("Globex")],
};

const INBOX = { [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} } } };

const signedInAs = (id: string) =>
  ({
    status: ACCOUNT_STATUS.SIGNED_IN,
    id,
    email: `${id}@example.com`,
    provider: "github",
  }) as const;

const DANA = signedInAs("dana");

const SAM = signedInAs("sam");

const WORD = {
  accountId: DANA.id,
  name: "Dana",
  email: DANA.email,
  flags: true,
  appVersion: "0.0.0",
  packaged: true,
};

let now = 0;

let visibility: DocumentVisibilityState = "visible";

let frames: FrameRequestCallback[] = [];

let sent: CaptureResult[] = [];

let stopSent: () => void = () => undefined;

const replay: SessionReplay = sessionReplay({
  platform: PRODUCT_PLATFORM.DESKTOP,
  projectApiKey: () => "phc_test",
  host: { api: "/k7x2", ui: "https://us.posthog.com" },
  address: "app://desktop/panel",
  namesOwnAddress: () => false,
  importRecorder: () => Promise.resolve(undefined),
});

beforeEach(() => {
  installScrollIntoView();
  now = 1000;
  visibility = "visible";
  frames = [];
  sent = [];
  stopSent = app.on("eventCaptured", (event) => sent.push(event));
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => frames.push(frame));
});

afterEach(() => {
  letAppWindowGo();
  stopSent();
  testQueryClientNow().clear();
  document.body.replaceChildren();
  localStorage.clear();
  vi.restoreAllMocks();
});

async function drawWindow(permitted: boolean): Promise<void> {
  replay.apply({ ...WORD, permitted });
  await vi.waitFor(() => expect(app.has_opted_out_capturing()).toBe(!permitted));
  handState({}, { account: DANA, tasks: TASKS, ...INBOX });
  await drawAppWindow({
    recordSurfaceEvent: (name, properties) => {
      const event = productEventFromWire({ name, at: Date.now(), properties });

      if (event !== undefined) replay.capture(event);
    },
  });
  drawFrames();
}

function drawFrames(): void {
  act(() => {
    for (const frame of frames.splice(0)) frame(now);
  });
}

async function press(place: number): Promise<void> {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: String(place),
        code: `Digit${String(place)}`,
        metaKey: true,
        cancelable: true,
      }),
    );
  });
  await settleWindow();
}

const ends = () =>
  sent
    .filter(({ event }) => event === "switch:end")
    .map(({ properties }) =>
      Object.fromEntries(Object.entries(properties).filter(([name]) => name.startsWith("switch_"))),
    );

test("a workspace switch counts its rung once the picked workspace is drawn, and names no one", async () => {
  await drawWindow(true);

  await press(2);
  expect(ends()).toEqual([]);
  now += 320;
  drawFrames();
  expect(ends()).toEqual([{ switch_kind: "workspace", switch_outcome: "ok", switch_ms: 300 }]);

  await press(1);
  visibility = "hidden";
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  drawFrames();
  expect(ends().slice(1)).toEqual([
    { switch_kind: "workspace", switch_outcome: "canceled", switch_ms: 0 },
  ]);
  const counted = sent.filter(({ event }) => event === "switch:end");
  expect(JSON.stringify(counted)).not.toMatch(/acme|globex/iu);
});

test("a member who shares no usage data sends no switch", async () => {
  await drawWindow(false);

  await press(2);
  now += 320;
  drawFrames();

  expect(ends()).toEqual([]);
});

test("an account switch is timed from the next account's sign-in reaching the window", async () => {
  await drawWindow(true);
  let deliver: (delivery: AppStateDelivery) => void = () => undefined;
  fakeAppBridge({
    requestAppState: () =>
      Promise.resolve(stateWith({}, { version: 1, account: DANA, tasks: TASKS })),
    onAppState: (listener) => {
      deliver = listener;

      return () => undefined;
    },
  });
  const following = followAppState(new QueryClient());
  await following.written;

  deliver({ version: 2, entries: { account: SAM } });
  now += 900;
  await layAppState(() => ({ account: SAM }));
  await settleWindow();
  drawFrames();
  following.stop();

  expect(ends()).toEqual([{ switch_kind: "account", switch_outcome: "ok", switch_ms: 800 }]);
});
