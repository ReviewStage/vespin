// @vitest-environment jsdom

import { FEEDBACK_KIND } from "@repo/features/feedback";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { mount } from "@repo/ui/testing/mount";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { expect, test, vi } from "vitest";
import { FeedbackDialog } from "./feedback-dialog.js";

function button(label: string): HTMLButtonElement | null {
  return document.querySelector(`button[aria-label="${label}"]`);
}

async function attach(name: string): Promise<void> {
  const picker = document.querySelector<HTMLInputElement>('input[type="file"]');

  if (picker === null) throw new Error("no file picker drawn");
  Object.defineProperty(picker, "files", {
    configurable: true,
    value: [new File(["picture"], name, { type: "image/png" })],
  });
  act(() => {
    picker.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await vi.waitFor(() => expect(button(`Remove ${name}`)).not.toBeNull());
}

test("an attached image opens in the viewer, and its remove button only removes it", async () => {
  mount(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(FeedbackDialog, {
        kind: FEEDBACK_KIND.FEEDBACK,
        account: undefined,
        onKind: () => {},
        onClose: () => {},
      }),
    ),
  );
  await attach("first.png");
  await attach("second.png");

  act(() => button("Remove first.png")?.click());
  expect(button("Open first.png")).toBeNull();
  expect(document.querySelector(".attachment-viewer")).toBeNull();

  act(() => button("Open second.png")?.click());
  expect(document.querySelector('.attachment-viewer img[alt="second.png"]')).not.toBeNull();
  expect(document.querySelector(`.attachment-viewer-title .${REPLAY_PRIVATE}`)?.textContent).toBe(
    "second.png",
  );
});
