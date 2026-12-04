// @vitest-environment jsdom

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { sessionReplay } from "./session-replay.js";

const client = (() => {
  const calls: unknown[][] = [];

  const heard =
    (name: string) =>
    (...args: unknown[]) =>
      void calls.push([name, ...args]);

  const posthog = {
    init: heard("init"),
    opt_in_capturing: heard("opt_in_capturing"),
    opt_out_capturing: heard("opt_out_capturing"),
    register: heard("register"),
    identify: heard("identify"),
    reset: heard("reset"),
    group: heard("group"),
    resetGroups: heard("resetGroups"),
    startSessionRecording: heard("startSessionRecording"),
    stopSessionRecording: heard("stopSessionRecording"),
    setPersonProperties: () => expect.unreachable("no person's properties are set here"),
    unsetPersonProperties: () => expect.unreachable("no person's properties are unset here"),
  };

  return { calls, posthog };
})();

afterEach(() => {
  client.calls.length = 0;
  delete window.__PosthogExtensions__;
});

test("the installed bundles still know every name the masking and the recorder rest on", () => {
  const resolve = createRequire(import.meta.url).resolve;
  const client = readFileSync(resolve("posthog-js/dist/module.no-external"), "utf8");
  const recorder = readFileSync(resolve("posthog-js/dist/posthog-recorder"), "utf8");

  const names = [
    "maskTextSelector",
    "maskAttributeFn",
    "maskAllInputs",
    "slimDOMOptions",
    "recordHeaders",
    "recordBody",
    "ph-no-capture",
    "ph-ignore-input",
    "_POSTHOG_REMOTE_CONFIG",
    "captureCanvas",
    "recordCanvas",
    "capture_performance",
    "enable_recording_console_log",
  ];

  for (const name of names) assert.ok(client.includes(name) || recorder.includes(name), name);
  assert.ok(recorder.includes("maskTextFn"), "maskTextFn");
  assert.ok(recorder.includes("__PosthogExtensions__.initSessionRecording"));
});

function testShell(): Parameters<typeof sessionReplay>[0] {
  return {
    platform: PRODUCT_PLATFORM.DESKTOP,
    projectApiKey: () => "test-project-key",
    host: { api: "https://us.i.posthog.com", ui: "https://us.posthog.com" },
    address: "app://desktop/panel",
    namesOwnAddress: () => false,
    importRecorder: () => Promise.resolve(undefined),
    importClient: () => Promise.resolve(client.posthog),
  };
}

test("the recorder is handed a text masking that shows only the words under the unmask mark", async () => {
  window.__PosthogExtensions__ = { initSessionRecording: () => undefined };
  sessionReplay(testShell())({
    permitted: true,
    appVersion: "0.0.0",
    packaged: true,
    accountId: "user-1",
  });
  await vi.waitFor(() => assert.ok(client.calls.some(([name]) => name === "init")));

  // SAFETY: `init` is handed the client's options second, as PostHog's own signature takes them.
  const options = client.calls.find(([name]) => name === "init")?.[2] as {
    session_recording: { maskTextFn: (text: string, element?: HTMLElement | null) => string };
  };

  const mask = options.session_recording.maskTextFn;
  document.body.innerHTML = renderToStaticMarkup(
    h(
      "div",
      null,
      h(
        ReplayUnmask,
        null,
        h("b", null, "Move to"),
        h(ReplayMask, null, h("i", null, "Alex")),
        h("div", { contentEditable: true, suppressContentEditableWarning: true }, "Typed"),
      ),
      h("u", null, "Plain"),
    ),
  );
  const at = (selector: string) => document.querySelector<HTMLElement>(selector);

  assert.equal(mask("Move to", at("b")), "Move to");
  assert.equal(mask("Alex", at("i")), "****");
  assert.equal(mask("Typed", at("[contenteditable]")), "*****");
  assert.equal(mask("Plain words", at("u")), "***** *****");
  assert.equal(mask("Orphan", null), "******");
});
