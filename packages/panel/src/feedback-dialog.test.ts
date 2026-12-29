// @vitest-environment jsdom

import assert from "node:assert/strict";
import { FEEDBACK_KIND, type FeedbackKind, type FeedbackSubmission } from "@repo/features/feedback";
import { ACT_KIND } from "@repo/host/acts";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { mount } from "@repo/ui/testing/mount";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, useState } from "react";
import { expect, test, vi } from "vitest";
import { FeedbackDialog } from "./feedback-dialog.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { settle, withQueryClient } from "./testing/copy-feedback.js";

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

function box(label: string): HTMLTextAreaElement {
  const field = document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`);
  assert(field, `The ${label} box is not drawn.`);

  return field;
}

function typeInto(field: HTMLTextAreaElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
      field,
      value,
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(name: string): void {
  const control = [
    ...document.querySelectorAll<HTMLElement>('button, [role="radio"], [role="tab"]'),
  ].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);

  assert(control, `${name} is not drawn.`);
  act(() => control.click());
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

test("Feedback and Prompt share one draft, and sending it clears both", async () => {
  const sent: FeedbackSubmission[] = [];
  fakeActPort({
    [ACT_KIND.FEEDBACK_SEND]: async ({ submission }) => {
      sent.push(submission);

      return { delivered: true };
    },
  });

  let open: (kind: FeedbackKind) => void = () => undefined;

  function Window() {
    const [kind, setKind] = useState<FeedbackKind | undefined>(FEEDBACK_KIND.FEEDBACK);
    open = setKind;

    return createElement(FeedbackDialog, {
      kind,
      account: undefined,
      onKind: setKind,
      onClose: () => setKind(undefined),
    });
  }

  mount(withQueryClient(createElement(Window)));
  await settle();

  typeInto(box("Feedback"), "Add a dark theme");
  await attach("shot.png");

  press("Prompt");
  expect(box("Prompt").value).toBe("Add a dark theme");
  expect(button("Remove shot.png")).not.toBeNull();

  typeInto(box("Prompt"), "Add a dark theme to Settings");
  press("Feedback");
  expect(box("Feedback").value).toBe("Add a dark theme to Settings");

  press("Prompt");
  press("Send");
  await settle();
  expect(sent).toMatchObject([
    {
      kind: FEEDBACK_KIND.PROMPT,
      message: "Add a dark theme to Settings",
      images: [{ name: "shot.png" }],
    },
  ]);

  act(() => open(FEEDBACK_KIND.FEEDBACK));
  expect(box("Feedback").value).toBe("");
  expect(button("Remove shot.png")).toBeNull();
  press("Prompt");
  expect(box("Prompt").value).toBe("");
});
