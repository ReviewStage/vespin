// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { Checkbox } from "./checkbox.js";

test.each([
  ["read-only, and asks nothing", true, 0],
  ["refused by its holder", false, 1],
])("a mixed box stays mixed after a press that is %s", async (_, readOnly, asked) => {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  const onChange = vi.fn();

  await act(async () =>
    root.render(
      createElement(Checkbox, {
        label: "Select all",
        checked: false,
        indeterminate: true,
        readOnly,
        onChange,
      }),
    ),
  );
  const box = page.querySelector<HTMLInputElement>("input");

  await act(async () => page.querySelector("label")?.click());
  expect(box?.indeterminate).toBe(true);
  expect(box?.checked).toBe(false);
  expect(onChange).toHaveBeenCalledTimes(asked);

  act(() => root.unmount());
  page.remove();
});

test("a box is named by its label alone, and described by its second line", () => {
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);

  act(() =>
    root.render(
      createElement(Checkbox, {
        label: "Weekly summary",
        description: "Sent on Mondays.",
        checked: false,
        onChange: () => undefined,
      }),
    ),
  );
  const box = page.querySelector("input");

  const words = (attribute: string) =>
    document.getElementById(box?.getAttribute(attribute) ?? "")?.textContent;

  expect(words("aria-labelledby")).toBe("Weekly summary");
  expect(words("aria-describedby")).toBe("Sent on Mondays.");

  act(() => root.unmount());
  page.remove();
});
