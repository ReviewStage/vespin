// @vitest-environment jsdom

import { gunzipSync } from "node:zlib";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { Conversation, ConversationContent } from "@repo/ui/conversation";
import { ignoredByReplay, REPLAY_LEFT_OUT, ReplayPrivate } from "@repo/ui/session-replay-marks";
import { text, valueFromJsonText, type WireValue } from "@repo/wire";
import type { CaptureResult } from "posthog-js/dist/module.no-external";
import posthog, { PostHog } from "posthog-js/dist/module.no-external";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import * as featureFlags from "./feature-flags.js";
import { sessionReplay } from "./session-replay.js";
import { CHAT_RUN, CHAT_SIDE, ChatBubble } from "./tasks/chat-bubble.js";
import { ManagerChatIntro, ManagerInstructionsProvider } from "./tasks/manager-chat-intro.js";

vi.hoisted(() => {
  globalThis.fetch = async () => new Response("{}", { status: 200 });
});

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  expect(posthog.sessionRecordingStarted()).toBe(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

const TYPED = "hunter2-again";

const TYPED_MASKED = `"${"*".repeat(TYPED.length)}"`;

const IGNORED = "one-time-code-481516";

const IGNORED_MASKED = `"${"*".repeat(IGNORED.length)}"`;

const FACE = {
  character: MANAGER_FACE_CHARACTER.GHOST,
  color: MANAGER_FACE_COLOR.BLUE,
  emoji: "👩🏽‍🚀",
};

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
        Conversation,
        null,
        h(
          ConversationContent,
          null,
          h(ManagerInstructionsProvider, {
            value: () => undefined,
            children: h(ManagerChatIntro, {
              name: "Chief of Staff",
              face: FACE,
            }),
          }),
          h(ManagerChatIntro, { name: "Payroll Pat", face: undefined }),
          h(ChatBubble, {
            side: CHAT_SIDE.SENT,
            run: CHAT_RUN.ALONE,
            children: h("p", null, "Ship the invoice page"),
          }),
        ),
      ),
      h("pre", null, h("span", null, "const key = 1;")),
      h("div", { contentEditable: true, suppressContentEditableWarning: true }, "Drafted reply"),
      h("input", { className: "typed", defaultValue: "hunter2" }),
      h("input", { className: "ignored" }),
      h("div", { className: REPLAY_LEFT_OUT }, "Remote screen"),
      h("div", { className: "open-tree" }),
      h(
        "div",
        { className: REPLAY_LEFT_OUT },
        h("div", { className: "private-tree" }),
        h("div", { className: "late-tree" }),
      ),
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

test.each([
  ["rejects", () => Promise.reject(new Error("chunk failed"))],
  ["lands without the recorder", () => Promise.resolve()],
])(
  "a recorder import that %s still starts the flag client, unrecorded",
  async (_, importRecorder) => {
    vi.stubGlobal("__PosthogExtensions__", undefined);
    const client = new PostHog();
    const install = vi.spyOn(featureFlags, "installFlagClient");
    stops.push(() => install.mockRestore());

    const { apply } = sessionReplay({
      platform: PRODUCT_PLATFORM.DESKTOP,
      projectApiKey: () => "phc_test",
      host: { api: "https://us.i.posthog.com", ui: "https://us.posthog.com" },
      address: "app://desktop/panel",
      namesOwnAddress: () => false,
      importRecorder,
      importClient: () => Promise.resolve(client),
    });

    const signedIn = { appVersion: "0.0.0", packaged: true, accountId: "user-1" };
    stops.push(() => apply({ ...signedIn, permitted: false, flags: false }));
    apply({ ...signedIn, permitted: true, flags: true });

    await vi.waitFor(() => expect(install).toHaveBeenCalledWith(client, expect.any(Function)));
    expect(client.get_distinct_id()).toBe("user-1");
    expect(client.config.disable_session_recording).toBe(true);
    expect(client.sessionRecordingStarted()).toBe(false);
  },
);

test("the flag client starts at once, and the recorder is fetched only once the window is idle", async () => {
  vi.stubGlobal("__PosthogExtensions__", undefined);
  const idle: (() => void)[] = [];
  vi.stubGlobal("requestIdleCallback", (work: () => void) => idle.push(work));
  const client = new PostHog();
  const install = vi.spyOn(featureFlags, "installFlagClient");
  stops.push(() => install.mockRestore());
  const importRecorder = vi.fn(() => Promise.resolve());

  const { apply } = sessionReplay({
    platform: PRODUCT_PLATFORM.DESKTOP,
    projectApiKey: () => "phc_test",
    host: { api: "https://us.i.posthog.com", ui: "https://us.posthog.com" },
    address: "app://desktop/panel",
    namesOwnAddress: () => false,
    importRecorder,
    importClient: () => Promise.resolve(client),
  });

  const signedIn = { appVersion: "0.0.0", packaged: true, accountId: "user-1" };
  stops.push(() => apply({ ...signedIn, permitted: false, flags: false }));
  apply({ ...signedIn, permitted: true, flags: true });

  await vi.waitFor(() => expect(install).toHaveBeenCalledWith(client, expect.any(Function)));
  expect(importRecorder).not.toHaveBeenCalled();

  for (const work of idle) work();
  expect(importRecorder).toHaveBeenCalledOnce();
});

test("a recording shows every word but those under the private mark, in code, typed, or left out", async () => {
  vi.useFakeTimers();
  drawPage();

  const { apply: applyReplay } = sessionReplay({
    platform: PRODUCT_PLATFORM.DESKTOP,
    projectApiKey: () => "phc_test",
    host: { api: "https://us.i.posthog.com", ui: "https://us.posthog.com" },
    address: "app://desktop/panel",
    namesOwnAddress: () => false,
    importRecorder: () => import("posthog-js/dist/posthog-recorder"),
  });

  const signedIn = { appVersion: "0.0.0", packaged: true, accountId: "user-1" };
  stops.push(() => applyReplay({ ...signedIn, permitted: false, flags: false }));
  applyReplay({ ...signedIn, permitted: true, flags: true });
  await vi.waitFor(() => expect(posthog.sessionRecordingStarted()).toBe(true));

  const sent: CaptureResult[] = [];
  stops.push(posthog.on("eventCaptured", (event) => sent.push(event)));
  const lateTree = document.querySelector(".late-tree")?.attachShadow({ mode: "open" });

  if (lateTree) lateTree.innerHTML = "<span>src/late.ts</span>";
  await vi.advanceTimersByTimeAsync(100);

  for (const tree of [".private-tree", ".late-tree"]) {
    const drawn = document.querySelector(tree)?.shadowRoot;
    drawn?.append(Object.assign(document.createElement("i"), { textContent: "src/key.ts" }));
    drawn?.querySelector("span")?.replaceChildren("src/renamed.ts");
  }

  document.querySelector(".ui-chat-bubble")?.append("One more thing");
  typeInto(".typed", TYPED);
  typeInto(".ignored", IGNORED);
  await vi.advanceTimersByTimeAsync(10_000);
  window.dispatchEvent(new Event("beforeunload"));
  const recording = opened(sent.filter((event) => event.event === "$snapshot"));

  for (const shown of [
    "Move to",
    "Changed files",
    "Edit instructions",
    FACE.emoji,
    '"tagName":"input"',
    TYPED_MASKED,
  ])
    expect(recording).toContain(shown);

  for (const hidden of [
    "Fix the login",
    "Chief of Staff",
    "Payroll Pat",
    "Ship the invoice page",
    "One more thing",
    "const key",
    "Drafted reply",
    "hunter2",
    TYPED,
    "src/auth.ts",
    "src/late.ts",
    "src/key.ts",
    "src/renamed.ts",
    "Remote screen",
    IGNORED,
    IGNORED_MASKED,
  ])
    expect(recording).not.toContain(hidden);
});
