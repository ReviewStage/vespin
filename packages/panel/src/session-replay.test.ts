// @vitest-environment jsdom

import { gunzipSync } from "node:zlib";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import {
  ignoredByReplay,
  REPLAY_LEFT_OUT,
  REPLAY_PRIVATE,
  ReplayMask,
  ReplayPrivate,
  ReplayUnmask,
} from "@repo/ui/session-replay-marks";
import { text, valueFromJsonText, type WireValue } from "@repo/wire";
import type { CaptureResult } from "posthog-js/dist/module.no-external";
import posthog from "posthog-js/dist/module.no-external";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { sessionReplay } from "./session-replay.js";

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  expect(posthog.sessionRecordingStarted()).toBe(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const TYPED = "hunter2-again";

const TYPED_MASKED = `"${"*".repeat(TYPED.length)}"`;

const IGNORED = "one-time-code-481516";

const IGNORED_MASKED = `"${"*".repeat(IGNORED.length)}"`;

const GZIP_MAGIC = "\u001f\u008b";

function opened(snapshots: readonly CaptureResult[]): string {
  return JSON.stringify(snapshots, (_, value: WireValue) => {
    const packed = text(value);

    return packed?.startsWith(GZIP_MAGIC) === true
      ? valueFromJsonText(gunzipSync(Buffer.from(packed, "latin1")).toString("utf8"))
      : value;
  });
}

function drawPage(): void {
  document.body.innerHTML = renderToStaticMarkup(
    h(
      "main",
      null,
      h("b", null, "Move to"),
      h(ReplayPrivate, null, h("i", null, "Fix the login")),
      h(
        ReplayMask,
        null,
        h("s", null, "Inbox excerpt"),
        h(ReplayUnmask, null, h("em", null, "Needs you")),
      ),
      h("pre", null, h("span", null, "const key = 1;")),
      h("div", { contentEditable: true, suppressContentEditableWarning: true }, "Drafted reply"),
      h("input", { className: "typed", defaultValue: "hunter2" }),
      h("input", { className: "ignored" }),
      h("div", { className: REPLAY_LEFT_OUT }, "Remote screen"),
      h("div", { className: "open-tree" }),
      h("div", { className: `private-tree ${REPLAY_PRIVATE}` }),
    ),
  );
  ignoredByReplay(document.querySelector<HTMLInputElement>(".ignored"));

  for (const [tree, file] of [
    [".open-tree", "Changed files"],
    [".private-tree", "src/auth.ts"],
  ] as const) {
    const shadow = document.querySelector(tree)?.attachShadow({ mode: "open" });

    if (shadow) shadow.innerHTML = `<span>${file}</span>`;
  }
}

function typeInto(selector: string, words: string): void {
  const input = document.querySelector<HTMLInputElement>(selector);

  if (input === null) throw new Error(`No input stands at ${selector}`);
  input.value = words;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

test("a recording shows every word but those under the private mark, in code, typed, or left out", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", () => Promise.resolve(new Response("{}", { status: 200 })));
  drawPage();

  const applyReplay = sessionReplay({
    platform: PRODUCT_PLATFORM.DESKTOP,
    projectApiKey: () => "phc_test",
    host: { api: "https://us.i.posthog.com", ui: "https://us.posthog.com" },
    address: "app://desktop/panel",
    namesOwnAddress: () => false,
    importRecorder: () => import("posthog-js/dist/posthog-recorder"),
  });

  const signedIn = { appVersion: "0.0.0", packaged: true, accountId: "user-1" };
  stops.push(() => applyReplay({ ...signedIn, permitted: false }));
  applyReplay({ ...signedIn, permitted: true });
  await vi.waitFor(() => expect(posthog.sessionRecordingStarted()).toBe(true));

  const sent: CaptureResult[] = [];
  stops.push(posthog.on("eventCaptured", (event) => sent.push(event)));
  typeInto(".typed", TYPED);
  typeInto(".ignored", IGNORED);
  await vi.advanceTimersByTimeAsync(10_000);
  const recording = opened(sent.filter((event) => event.event === "$snapshot"));

  for (const shown of ["Move to", "Needs you", "Changed files", '"tagName":"input"', TYPED_MASKED])
    expect(recording).toContain(shown);

  for (const hidden of [
    "Fix the login",
    "Inbox excerpt",
    "const key",
    "Drafted reply",
    "hunter2",
    TYPED,
    "src/auth.ts",
    "Remote screen",
    IGNORED,
    IGNORED_MASKED,
  ])
    expect(recording).not.toContain(hidden);
});
