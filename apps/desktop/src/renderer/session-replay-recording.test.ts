// @vitest-environment jsdom

import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import type { SessionReplayBootstrap } from "@repo/gateway/window-session";
import { CHOICE_SELECT, ChoiceList, TabCard, useFilePicker } from "@repo/ui";
import { writeWithheldSheet } from "@repo/ui/session-replay-marks";
import {
  isRecord,
  isWireArray,
  jsonRoundTrip,
  text,
  valueFromJsonText,
  type WireValue,
} from "@repo/wire";
import posthog, { type CaptureResult } from "posthog-js/dist/module.no-external";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { desktopReplay } from "./session-replay";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const adoptedSheets = new WeakMap<Document, readonly CSSStyleSheet[]>();

Object.defineProperty(Document.prototype, "adoptedStyleSheets", {
  configurable: true,
  get(this: Document) {
    return adoptedSheets.get(this) ?? [];
  },
  set(this: Document, sheets: readonly CSSStyleSheet[]) {
    adoptedSheets.set(this, [...sheets]);
  },
});

const requests = vi.hoisted(() => {
  const made: string[] = [];
  globalThis.fetch = async (url) => {
    made.push(String(url));

    return new Response("{}", { status: 200 });
  };

  return made;
});

const WORDS = [
  "Quarterly",
  "roadmap",
  "feature-branch",
  "Delete",
  "typed-secret",
  "Folder",
  "private-token",
  "acme/launch-plans",
  "budget-2027.pdf",
  "workspace-71a2",
  "workspace-8c4d",
  "task-3f0e",
  "task-5a6b",
  "launch-review",
  "thread-04aa",
  "thread-9b1c",
  "message-2d7e",
  "standup-notes",
  "c25hcHNob3Q",
];

const GZIP_MAGIC = "\u001f\u008b";

const PERSON = { name: "Ada Lovelace", email: "ada@app.test" } as const;

function bootstrap(permitted: boolean, accountId = "user-1"): SessionReplayBootstrap {
  return { permitted, flags: permitted, appVersion: "1.2.3", packaged: true, accountId, ...PERSON };
}

function drawPage(): void {
  document.body.innerHTML = `
    <link rel="stylesheet" href="styles.css" />
    <!-- standup-notes -->
    <main>
      <h1>Settings</h1>
      <p class="ph-mask">Quarterly roadmap</p>
      <a href="https://example.test/invite?token=private-token">Open the invite</a>
      <svg><use href="#file-icon-ts" /></svg>
      <p title="feature-branch" aria-label="Folder">Branch</p>
      <button type="button">Archive</button>
      <input value="typed-secret" placeholder="Filter branches" />
      <span class="ph-mask"><input placeholder="Folder" /></span>
      <div contenteditable="true" role="textbox" aria-placeholder="Delete">
        <p>typed-secret <span contenteditable="false" data-chip="skill"><span class="skill-chip">/feature-branch</span></span></p>
      </div>
      <ul>
        <li class="sidebar-repository">
          <span data-thread="thread-9b1c" data-message-id="message-2d7e">Sidebar</span>
          <span class="ph-mask" id="thread-9b1c">Thread</span>
          <label class="ph-mask" for="thread-9b1c" aria-describedby="thread-9b1c">Name</label>
        </li>
      </ul>
      <svg>
        <rect class="ph-mask" name="thread-9b1c" width="8" height="8" />
        <a xlink:href="https://example.test/ticket?token=private-token"><text>Ticket</text></a>
      </svg>
      <data value="thread-9b1c">Value</data>
    </main>`;
}

function Controls(): React.JSX.Element {
  const picker = useFilePicker({ onFiles: () => undefined });

  return createElement(
    "div",
    null,
    createElement(ChoiceList<string>, {
      legend: "Workspace",
      select: CHOICE_SELECT.ONE,
      options: [
        { value: "workspace-71a2", label: "Inbox" },
        { value: "workspace-8c4d", label: "Board" },
      ],
      value: ["workspace-8c4d"],
      onChange: () => undefined,
    }),
    createElement(ChoiceList<string>, {
      legend: "Tasks",
      select: CHOICE_SELECT.MANY,
      options: [
        { value: "task-3f0e", label: "Ready" },
        { value: "task-5a6b", label: "Done" },
      ],
      value: [],
      onChange: () => undefined,
    }),
    createElement(TabCard, {
      icon: null,
      picture: "data:image/jpeg;base64,c25hcHNob3Q=",
      label: "Inbox",
      chosen: false,
      onPoint: () => undefined,
      onPick: () => undefined,
    }),
    picker.input,
  );
}

async function drawControls(): Promise<void> {
  const host = document.createElement("div");
  document.querySelector("main")?.append(host);
  await act(async () => createRoot(host).render(createElement(Controls)));
}

async function useControls(): Promise<void> {
  await act(async () => {
    document.querySelector<HTMLElement>('[role="radio"]')?.click();
    document.querySelector<HTMLElement>('[role="checkbox"]')?.click();
  });
  const picker = document.querySelector<HTMLInputElement>('input[type="file"]');

  if (!picker) return;
  Object.defineProperty(picker, "value", {
    configurable: true,
    get: () => "C:\\fakepath\\budget-2027.pdf",
    set: () => undefined,
  });
  picker.dispatchEvent(new Event("change", { bubbles: true }));
}

function adoptSheets(): void {
  const own = new CSSStyleSheet();
  own.replaceSync(".own-sheet-rule { margin: 0; }");
  const measuring = new CSSStyleSheet();
  writeWithheldSheet(measuring, "#description-diagram-1 .launch-review > * { font-size: 30px; }");
  const thread = new CSSStyleSheet();
  writeWithheldSheet(thread, "");
  document.adoptedStyleSheets = [own, measuring, thread];
  writeWithheldSheet(thread, '.comment-mark[data-threads~="thread-04aa"] { padding: 1px; }');
}

function usePage(): void {
  const button = document.querySelector("button");
  button?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const input = document.querySelector("input");

  if (!input) return;
  input.value = "typed-secret, again";
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function opened(value: WireValue): WireValue {
  const asText = text(value);

  if (asText !== undefined) {
    return asText.startsWith(GZIP_MAGIC)
      ? valueFromJsonText(gunzipSync(Buffer.from(asText, "latin1")).toString("utf8"))
      : value;
  }

  if (isWireArray(value)) return value.map(opened);

  if (!isRecord(value)) return value;

  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, opened(entry)]));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the recorder loads before anything records, a stop while it loads holds, and what it records shows the app's words and none of a person's", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("PACKAGED_POSTHOG_PROJECT_API_KEY", "phc_test");
  vi.stubGlobal("PACKAGED_WITH_DEVELOPER_ID_SIGNING", true);
  drawPage();

  const landing = Promise.withResolvers<void>();
  const importRecorder = () => landing.promise;

  desktopReplay.apply(bootstrap(true), importRecorder);
  assert.equal(posthog.sessionRecordingStarted(), false);

  desktopReplay.apply(bootstrap(false), importRecorder);
  await import("posthog-js/dist/posthog-recorder");
  landing.resolve();
  await vi.advanceTimersByTimeAsync(10_000);
  assert.equal(posthog.sessionRecordingStarted(), false);
  assert.deepEqual(requests, []);

  desktopReplay.apply(bootstrap(true), importRecorder);
  assert.equal(posthog.sessionRecordingStarted(), true);

  const sent: CaptureResult[] = [];
  posthog.on("eventCaptured", (event) => sent.push(event));
  usePage();
  await drawControls();
  await useControls();
  adoptSheets();
  await vi.advanceTimersByTimeAsync(10_000);
  window.dispatchEvent(new Event("beforeunload"));
  const snapshots = jsonRoundTrip(sent.filter((event) => event.event === "$snapshot"));
  const recording = JSON.stringify(snapshots === undefined ? undefined : opened(snapshots));

  for (const tag of ["h1", "a", "button", "img", "input", "div"]) {
    assert.ok(recording.includes(`"tagName":"${tag}"`), tag);
  }

  assert.ok(recording.includes("styles.css"), "the stylesheet's address");
  assert.ok(recording.includes("#file-icon-ts"), "the icon's symbol");
  assert.ok(recording.includes("own-sheet-rule"), "the panel's own adopted sheet");

  for (const word of ["Settings", "Archive", "Board", "Filter branches"])
    assert.ok(recording.includes(word), word);

  for (const word of WORDS) assert.ok(!recording.includes(word), word);

  desktopReplay.apply(bootstrap(false), importRecorder);
  desktopReplay.apply(bootstrap(true, "user-4"), importRecorder);
  await vi.advanceTimersByTimeAsync(10_000);
  const identify = sent.find((event) => event.event === "$identify");
  assert.equal(identify?.properties.app_version, "1.2.3");
  assert.equal(identify?.properties.packaged, true);
});

test("a product event waits for the signed-in member, carries their workspace and session, and stops with usage data", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("PACKAGED_POSTHOG_PROJECT_API_KEY", "phc_test");
  vi.stubGlobal("PACKAGED_WITH_DEVELOPER_ID_SIGNING", true);
  const importRecorder = () => import("posthog-js/dist/posthog-recorder");

  const count = () =>
    desktopReplay.capture({ name: PRODUCT_EVENT.CALL_SHARE_START, at: Date.now(), properties: {} });

  const sent: CaptureResult[] = [];
  posthog.on("eventCaptured", (event) => sent.push(event));
  const counted = () => sent.filter((event) => event.event === PRODUCT_EVENT.CALL_SHARE_START);

  desktopReplay.apply(bootstrap(false), importRecorder);
  count();
  desktopReplay.apply(
    { permitted: true, flags: true, appVersion: "1.2.3", packaged: true },
    importRecorder,
  );
  count();
  assert.equal(counted().length, 0);

  requests.length = 0;
  desktopReplay.apply({ ...bootstrap(true, "user-7"), workspaceId: "workspace-1" }, importRecorder);
  await vi.advanceTimersByTimeAsync(10_000);
  const [event, ...rest] = counted();
  assert.deepEqual(rest, []);
  assert.equal(event?.properties.distinct_id, "user-7");
  assert.deepEqual(event?.properties.$groups, { workspace: "workspace-1" });
  assert.ok(event?.properties.$session_id);
  assert.equal(event?.properties.platform, "desktop");
  assert.ok(requests.length > 0);

  for (const url of requests) assert.ok(url.startsWith("https://vespin.dev/k7x2/"), url);

  desktopReplay.apply(bootstrap(false, "user-7"), importRecorder);
  count();
  desktopReplay.apply(bootstrap(true, "user-7"), importRecorder);
  await vi.advanceTimersByTimeAsync(10_000);
  assert.equal(counted().length, 1);
});

test("an ad-hoc build reads flags and sends nothing, even for a member who shares usage data", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("PACKAGED_POSTHOG_PROJECT_API_KEY", "phc_test");
  const importRecorder = vi.fn(() => import("posthog-js/dist/posthog-recorder"));
  desktopReplay.apply(bootstrap(false), importRecorder);
  await vi.advanceTimersByTimeAsync(10_000);
  const sent: CaptureResult[] = [];
  posthog.on("eventCaptured", (event) => sent.push(event));

  requests.length = 0;
  desktopReplay.apply(bootstrap(true, "user-9"), importRecorder);
  desktopReplay.capture({
    name: PRODUCT_EVENT.CALL_SHARE_START,
    at: Date.now(),
    properties: {},
  });
  await vi.advanceTimersByTimeAsync(10_000);

  assert.equal(posthog.get_distinct_id(), "user-9");
  assert.equal(posthog.sessionRecordingStarted(), false);
  assert.deepEqual(sent, []);
  assert.equal(importRecorder.mock.calls.length, 0);
  assert.ok(requests.length > 0);

  for (const url of requests) assert.ok(url.startsWith("https://vespin.dev/k7x2/flags/"), url);
});
