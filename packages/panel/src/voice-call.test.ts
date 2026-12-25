// @vitest-environment jsdom

import { FAILURE_KIND, type ShownFailureReport } from "@repo/features/shown-failure";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { installShownFailureReporter } from "./failure-report.js";
import { FAKE_ANSWER, fakeActs } from "./testing/app-bridge.js";
import { fakeAppPlatform } from "./testing/app-platform.js";
import { handState } from "./testing/app-state.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "./testing/copy-feedback.js";
import { standingToastWords } from "./testing/toast.js";
import { ToastHost } from "./toast-host.js";
import { useVoiceCall, type VoiceCall, VoiceCallProvider } from "./voice-call.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const DENIED_IN_BROWSER = "Allow the microphone in your browser and system settings.";

const DENIED_ON_MAC =
  "The microphone is not allowed. Allow it in System Settings › Privacy & Security › Microphone.";

const NOT_OPENED = "Couldn't open the microphone.";

let root: Root | undefined;

let voice: VoiceCall | undefined;

let restores: (() => void)[] = [];

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  voice = undefined;

  for (const restore of restores) restore();
  restores = [];
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function Caller(): null {
  voice = useVoiceCall();

  return null;
}

async function callWithMicrophone(platform: { browserTab?: true }, cause: Error) {
  const reports: ShownFailureReport[] = [];
  fakeActs({ act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }) });
  handState({});
  restores = [
    fakeAppPlatform(platform),
    installShownFailureReporter((report) => {
      reports.push(report);

      return undefined;
    }, testQueryClientNow()),
  ];
  vi.stubGlobal("navigator", {
    ...navigator,
    mediaDevices: { getUserMedia: () => Promise.reject(cause) },
  });

  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root?.render(
      withQueryClient(
        createElement(VoiceCallProvider, null, createElement(Caller), createElement(ToastHost)),
      ),
    ),
  );
  await settleQueries();
  act(() => voice?.start({ agentId: "agent-fixture", taskId: null }));
  await settleQueries();

  return { words: standingToastWords(), kinds: reports.map((report) => report.kind) };
}

test.each([
  { name: "NotAllowedError", platform: { browserTab: true }, words: DENIED_IN_BROWSER },
  { name: "NotAllowedError", platform: {}, words: DENIED_ON_MAC },
  { name: "NotFoundError", platform: { browserTab: true }, words: NOT_OPENED },
  { name: "NotReadableError", platform: { browserTab: true }, words: NOT_OPENED },
] as const)(
  "a call the member's own microphone refuses with $name says so and is reported as a refusal",
  async ({ name, platform, words }) => {
    expect(await callWithMicrophone(platform, new DOMException("", name))).toEqual({
      words: [words],
      kinds: [FAILURE_KIND.REFUSED],
    });
  },
);

test("a call whose microphone fails for any other reason is still reported as unexpected", async () => {
  expect(await callWithMicrophone({ browserTab: true }, new TypeError("not a constraint"))).toEqual(
    { words: [NOT_OPENED], kinds: [FAILURE_KIND.UNEXPECTED] },
  );
});
