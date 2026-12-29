// @vitest-environment jsdom

import assert from "node:assert/strict";
import { FEEDBACK_KIND, type FeedbackKind, type FeedbackSubmission } from "@repo/features/feedback";
import { ACT_KIND } from "@repo/host/acts";
import { pngBytes } from "@repo/wire/testing";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { FeedbackDialog } from "./feedback-dialog.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { settle, withQueryClient } from "./testing/copy-feedback.js";

function box(label: string): HTMLTextAreaElement {
  const field = document.body.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`);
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

function pasteInto(field: HTMLTextAreaElement, file: File): void {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { files: [file], getData: () => "" } });
  act(() => {
    field.dispatchEvent(event);
  });
}

function press(name: string): void {
  const control = [
    ...document.body.querySelectorAll<HTMLElement>('button, [role="radio"], [role="tab"]'),
  ].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);

  assert(control, `${name} is not drawn.`);
  act(() => control.click());
}

function screenshots(): number {
  return document.body.querySelectorAll('[aria-label="Screenshots"] li').length;
}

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

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(withQueryClient(createElement(Window))));
  await settle();

  typeInto(box("Feedback"), "Add a dark theme");
  pasteInto(
    box("Feedback"),
    new File([new Uint8Array(pngBytes(8, 8))], "shot.png", { type: "image/png" }),
  );
  await vi.waitFor(async () => {
    await settle();
    expect(screenshots()).toBe(1);
  });

  press("Prompt");
  expect(box("Prompt").value).toBe("Add a dark theme");
  expect(screenshots()).toBe(1);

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
  expect(screenshots()).toBe(0);
  press("Prompt");
  expect(box("Prompt").value).toBe("");

  act(() => root.unmount());
  document.body.replaceChildren();
});
