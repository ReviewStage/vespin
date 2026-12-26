import "../src/app/app.css";
import { CHOICE_LOOK, ChoiceList, DIALOG_SIZE, Dialog, TextField } from "@repo/ui";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

const FIELD_EDGE = 1;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

function drawnInDialog(children: ReactNode): HTMLElement {
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  onTestFinished(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });
  act(() =>
    root.render(
      h(Dialog, {
        open: true,
        size: DIALOG_SIZE.WIDE,
        title: "Run a command?",
        onDismiss: () => undefined,
        children,
      }),
    ),
  );
  const body = document.querySelector<HTMLElement>('[data-slot="dialog-body"]');

  if (body === null) throw new Error("The dialog did not draw");

  return body;
}

test("a dialog's scrolling body leaves room for the edge drawn around a field", () => {
  const body = drawnInDialog(h(TextField, { label: "Note", value: "", onChange: () => undefined }));

  const clip = body.getBoundingClientRect();
  const field = body.querySelector(".ui-tf__box")?.getBoundingClientRect() ?? new DOMRect();

  expect(field.width).toBeGreaterThan(0);
  expect(field.left - clip.left).toBeGreaterThanOrEqual(FIELD_EDGE);
  expect(clip.right - field.right).toBeGreaterThanOrEqual(FIELD_EDGE);
  expect(field.top - clip.top).toBeGreaterThanOrEqual(FIELD_EDGE);
  expect(clip.bottom - field.bottom).toBeGreaterThanOrEqual(FIELD_EDGE);
});

test("a marked choice shows its pick by its mark, with no edge that reads as focus", () => {
  const body = drawnInDialog(
    h(ChoiceList, {
      legend: "How often",
      look: CHOICE_LOOK.MARKED,
      options: [{ value: "always", label: "Always" }],
      value: ["always"],
      onChange: () => undefined,
    }),
  );

  const picked = body.querySelector('[aria-checked="true"]');

  if (picked === null) throw new Error("No choice is picked");
  expect(getComputedStyle(picked).boxShadow).toBe("none");
});
