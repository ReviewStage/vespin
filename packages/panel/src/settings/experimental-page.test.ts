// @vitest-environment jsdom

import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import {
  explainFlagClientAbsence,
  FLAG_CLIENT_ABSENCE,
  installFlagClient,
} from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { OpenFeedbackProvider } from "../open-feedback.js";
import { type SessionReplayWord, sessionReplay } from "../session-replay.js";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { useSessionReplay } from "../use-startup-work.js";
import { ExperimentalPage } from "./experimental-page.js";

const LOADING = "Loading your experiments";

const roots: Root[] = [];

function StartupWork(): null {
  const { run } = stateWith({}, {});
  useSessionReplay(run, { permitted: true, halted: false, accountId: "user-1" }, true, undefined);

  return null;
}

function applyReplay(projectApiKey: string, word: Partial<SessionReplayWord> = {}): void {
  sessionReplay({
    platform: PRODUCT_PLATFORM.DESKTOP,
    projectApiKey: () => projectApiKey,
    host: { api: "https://us.i.posthog.com", ui: "https://us.posthog.com" },
    address: "app://desktop/panel",
    namesOwnAddress: () => false,
    importRecorder: () => Promise.reject(new Error("no recorder")),
    importClient: () => Promise.reject(new Error("no client")),
  }).apply({
    permitted: true,
    flags: true,
    appVersion: "1.0.0",
    packaged: true,
    accountId: "user-1",
    ...word,
  });
}

afterEach(() => {
  explainFlagClientAbsence(FLAG_CLIENT_ABSENCE.STARTING);

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

async function drawPage(openFeedback = vi.fn()): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(
      withQueryClient(
        createElement(OpenFeedbackProvider, {
          value: openFeedback,
          children: createElement(ExperimentalPage, { signedIn: true }),
        }),
      ),
    ),
  );

  return container;
}

function switches(page: HTMLElement): readonly HTMLElement[] {
  return [...page.querySelectorAll<HTMLElement>('[role="switch"]')];
}

function drawn(page: HTMLElement): readonly (readonly [string | null, string | null])[] {
  return switches(page).map((each) => [
    each.getAttribute("aria-label"),
    each.getAttribute("aria-checked"),
  ]);
}

test("each early access feature is a switch that enrolls the member, with its feedback link", async () => {
  onTestFinished(installFlagClient(fixtureFlagClient([FEATURE_FLAG.SUGGESTED_REPLIES])));
  const openFeedback = vi.fn();
  const page = await drawPage(openFeedback);

  await vi.waitFor(() =>
    expect(drawn(page)).toEqual([
      ["Inbox views", "false"],
      ["Nudge quiet tasks", "false"],
      ["Suggested replies", "true"],
    ]),
  );

  act(() => switches(page)[0]?.click());
  act(() => switches(page)[2]?.click());
  expect(drawn(page).map(([, on]) => on)).toEqual(["true", "false", "false"]);

  act(() => page.querySelector<HTMLElement>("button:not([role])")?.click());
  expect(openFeedback).toHaveBeenCalledWith({
    flag: FEATURE_FLAG.INBOX_VIEWS,
    name: "Inbox views",
  });
});

test("a list PostHog never answers says so", async () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  onTestFinished(
    installFlagClient({ ...fixtureFlagClient(), getEarlyAccessFeatures: () => undefined }),
  );
  const page = await drawPage();
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  expect(page.textContent).toBe("Couldn't load your experiments.");
});

test("a flag client still starting shows the list loading, then the list", async () => {
  const page = await drawPage();
  expect(page.textContent).toContain(LOADING);
  expect(page.textContent).not.toContain("No experiments.");

  await act(async () => onTestFinished(installFlagClient(fixtureFlagClient())));
  await vi.waitFor(() => expect(switches(page)).toHaveLength(3));
});

test("opening the page starts the flag client before the window goes idle", async () => {
  vi.stubGlobal("requestIdleCallback", () => 1);
  vi.stubGlobal("cancelIdleCallback", () => undefined);
  onTestFinished(() => void vi.unstubAllGlobals());
  const applySessionReplay = vi.fn();
  fakeAppPlatform({ applySessionReplay });
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  act(() => root.render(createElement(StartupWork)));
  expect(applySessionReplay).not.toHaveBeenCalled();

  await drawPage();
  expect(applySessionReplay).toHaveBeenCalledOnce();
});

test.each([
  ["no project key", "", {}],
  ["no flags, as unpackaged", "phc_test", { permitted: false, flags: false, packaged: false }],
])("a build with no flag client (%s) has no experiments", async (_, key, word) => {
  applyReplay(key, word);
  expect((await drawPage()).textContent).toBe("No experiments.");
});

test("a flag client that fails to load says so rather than loading forever", async () => {
  applyReplay("phc_test");
  const page = await drawPage();
  await vi.waitFor(() => expect(page.textContent).toBe("Couldn't load your experiments."));
});
