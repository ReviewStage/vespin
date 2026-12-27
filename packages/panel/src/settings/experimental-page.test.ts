// @vitest-environment jsdom

import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { EXPERIMENT } from "@repo/settings";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { OpenFeedbackProvider } from "../open-feedback.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { ExperimentalPage } from "./experimental-page.js";

const roots: Root[] = [];

afterEach(() => {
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
  expect(openFeedback).toHaveBeenCalledWith(EXPERIMENT.INBOX_VIEWS);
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

test("a build with no flag client has no experiments", async () => {
  expect((await drawPage()).textContent).toBe("No experiments.");
});
