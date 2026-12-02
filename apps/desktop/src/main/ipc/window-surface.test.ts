import assert from "node:assert/strict";
import { afterEach, it } from "@effect/vitest";
import type { ActSender } from "@repo/host/act-port";
import { type TestActPort, testActPort } from "@repo/host/act-port/testing";
import { WINDOW_SURFACE_ACT_KIND } from "@repo/host/contract";
import { LID_STATE, MICROPHONE_STATUS, MICROPHONE_TRANSPORT } from "@repo/settings/microphone";
import { Effect } from "effect";
import type { WebContents } from "electron";
import { windowSurfaceProcedures } from "./window-surface";

/**
 * What a window asks of the system it is drawn on, called on the act port as
 * a window calls it: the microphone asked for and counted, its route probed
 * afresh, the panel focused and a file saved from a panel alone, words and
 * a picture copied, a mail and the notification settings opened, the test
 * notification posted, and feedback carried. A sender this build does not
 * trust, a key a payload does not name, and a payload sent to a kind that
 * takes none are each refused in the kind's own words. Synthetic values
 * throughout.
 */

const KIND = WINDOW_SURFACE_ACT_KIND;

const DISPLAY = 7;

const ROUTE = {
  defaultTransport: MICROPHONE_TRANSPORT.BLUETOOTH,
  lid: LID_STATE.OPEN,
  builtInName: "MacBook Pro Microphone",
};

const UNDRAWN_PNG = "AAAA";

/** Every act port a fixture opened, closed once its test is done. */
const ports: TestActPort<WebContents>[] = [];

afterEach(() => {
  for (const port of ports.splice(0)) port.close();
});

/** The system as the test scripts it, writing down everything it was asked. */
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
      // The other window stands for the floating call window, the one window a press is taken from.
      pressVoiceCall: (sender, press) =>
        sender === otherContents && heard.push(`press:${press.press}`) > 0,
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

// Note that the regression this catches is a window handing the phone a page of another site, or one the app's scheme names, which macOS refuses as a browsing activity's page.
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
