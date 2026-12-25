import assert from "node:assert/strict";
import { afterEach, it } from "@effect/vitest";
import type { ActSender } from "@repo/host/act-port";
import { type TestActPort, testActPort } from "@repo/host/act-port/testing";
import { WINDOW_SURFACE_ACT_KIND } from "@repo/host/contract";
import { MAC_PERMISSION } from "@repo/settings/mac-permissions";
import { LID_STATE, MICROPHONE_STATUS, MICROPHONE_TRANSPORT } from "@repo/settings/microphone";
import { Effect } from "effect";
import type { WebContents } from "electron";
import { windowSurfaceProcedures } from "./window-surface";

const KIND = WINDOW_SURFACE_ACT_KIND;

const DISPLAY = 7;

const ROUTE = {
  defaultTransport: MICROPHONE_TRANSPORT.BLUETOOTH,
  lid: LID_STATE.OPEN,
  builtInName: "MacBook Pro Microphone",
};

const UNDRAWN_PNG = "AAAA";

const NO_SYMBOLS = {
  [MAC_PERMISSION.NOTIFICATIONS]: "",
  [MAC_PERMISSION.FULL_DISK_ACCESS]: "",
  [MAC_PERMISSION.SCREEN_RECORDING]: "",
  [MAC_PERMISSION.ACCESSIBILITY]: "",
  [MAC_PERMISSION.MICROPHONE]: "",
};

const ports: TestActPort<WebContents>[] = [];

afterEach(() => {
  for (const port of ports.splice(0)) port.close();
});

function fixture() {
  // SAFETY: the procedures read a sender by identity alone; one inert object is one window.
  const panelContents = {} as WebContents;
  // SAFETY: as above, a second window.
  const otherContents = {} as WebContents;
  const heard: string[] = [];
  const events: unknown[] = [];

  const port = testActPort(
    windowSurfaceProcedures({
      panels: {
        displayIdFor: (sender) => (sender === panelContents ? DISPLAY : undefined),
        focusIfExpanded: (displayId) => heard.push(`focus:${displayId}`),
      },
      requestMicrophone: async () => MICROPHONE_STATUS.GRANTED,
      watchMicrophoneUntilActive: () => void heard.push("watch microphone"),
      microphoneRoute: () => ROUTE,
      microphoneRouteWatcher: () => ({
        start: () => true,
        stop: () => undefined,
        probe: () => void heard.push("probe"),
      }),
      recordProductEvent: (name, properties) => events.push({ name, properties }),
      openExternal: async (url) => {
        heard.push(`open:${url}`);
      },
      openLoginItems: async () => void heard.push("login items"),
      copyText: (words) => heard.push(`copy:${words}`),
      copyRich: ({ html, text }) => heard.push(`copy rich:${html}:${text}`),
      copyImage: (png) => {
        heard.push(`copy image:${png}`);

        return png !== UNDRAWN_PNG;
      },
      saveFile: async (sender, name, text) => {
        heard.push(`save:${sender === panelContents ? "panel" : "other"}:${name}:${text}`);

        return true;
      },
      captureScreen: async (sender, rect) => {
        heard.push(`capture:${sender === panelContents ? "panel" : "other"}:${rect.width}`);

        return { jpeg: "cGl4ZWxz", capturedAt: 1 };
      },
      deliverFeedback: (submission) =>
        Effect.sync(() => {
          heard.push(`feedback:${submission.message}`);

          return { delivered: true };
        }),
      tellUnsavedWork: (sender, holding) =>
        heard.push(`unsaved:${sender === panelContents ? "panel" : "other"}:${holding}`),
      tellMenuOffers: (_sender, commands) => heard.push(`offers:${commands.join()}`),
      tellHandoff: (_sender, activity) => heard.push(`handoff:${activity?.webpageUrl ?? "none"}`),
      tellVoiceCall: (sender, call) =>
        heard.push(`call:${sender === panelContents ? "panel" : "other"}:${call?.stage ?? "none"}`),
      pressVoiceCall: (sender, press) =>
        sender === otherContents && heard.push(`press:${press.press}`) > 0,
      pickShare: (sender, pick) =>
        sender === panelContents && heard.push(`pick:${pick.sourceId ?? "none"}`) > 0,
      permissionGuide: {
        open: async (permission) => void heard.push(`guide:${permission}`),
        close: () => void heard.push("guide closed"),
        drag: (sender) => sender === otherContents,
        fit: (sender) => sender === otherContents,
        paneOpened: (permission) => void heard.push(`pane:${permission}`),
        paneLeft: () => void heard.push("pane left"),
        art: async () => ({ appIcon: "", symbols: NO_SYMBOLS }),
      },
      notificationPrompt: { ask: () => void heard.push("notifications asked") },
      resetStaleGrant: async (permission) => void heard.push(`reset:${permission}`),
      notificationSettingsUrl: () => "x-apple.systempreferences:notifications",
    }),
  );

  ports.push(port);

  const panel: ActSender<WebContents> = {
    sender: panelContents,
    panel: true,
  };

  const other: ActSender<WebContents> = { sender: otherContents, panel: false };

  return { port, panel, other, heard, events };
}

it("a panel hands off a page of ours, or none, and another site's or the app scheme's is refused", async () => {
  const { port, panel, heard } = fixture();
  const refused = { refused: "Could not tell the Mac what this window shows." };
  const page = "https://vespin.dev/acme/task/task-1";

  assert.deepEqual(
    await port.call(panel, KIND.WINDOW_HANDOFF, { activity: { webpageUrl: page } }),
    {
      answer: undefined,
    },
  );
  assert.deepEqual(await port.call(panel, KIND.WINDOW_HANDOFF, { activity: null }), {
    answer: undefined,
  });
  assert.deepEqual(
    await port.call(panel, KIND.WINDOW_HANDOFF, {
      activity: { webpageUrl: "https://example.com/acme/task/task-1" },
    }),
    refused,
  );
  assert.deepEqual(
    await port.call(panel, KIND.WINDOW_HANDOFF, {
      activity: { webpageUrl: "vespin://vespin.dev/acme/task/task-1" },
    }),
    refused,
  );
  assert.deepEqual(heard, [`handoff:${page}`, "handoff:none"]);
});

it("a sender this build does not trust is refused in each kind's own words", async () => {
  const { port, panel, heard } = fixture();
  const untrusted = { trusted: false };

  assert.deepEqual(await port.call(panel, KIND.MICROPHONE_REQUEST, undefined, untrusted), {
    refused: "Could not ask for the microphone on this system.",
  });
  assert.deepEqual(await port.call(panel, KIND.WINDOW_COPY_TEXT, { words: "secret" }, untrusted), {
    refused: "Could not copy that to the clipboard on this system.",
  });
  assert.deepEqual(await port.call(panel, KIND.CONTACT_EMAIL, undefined, untrusted), {
    refused: "Could not open a new email on this system.",
  });
  assert.deepEqual(heard, []);
});
