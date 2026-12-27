// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SecretField } from "./secret-field.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function Field({ start }: { start: string }): React.JSX.Element {
  const [value, setValue] = useState(start);

  return createElement(SecretField, {
    label: "Header value",
    saved: true,
    value,
    onChange: setValue,
  });
}

function drawn(start: string): HTMLInputElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(Field, { start })));
  const input = container.querySelector("input");

  if (input === null) throw new Error("no field was drawn");

  return input;
}

test("a saved secret reads as masked, with nothing to reveal until one is typed", () => {
  const empty = drawn("");
  const said = empty.getAttribute("aria-describedby")?.split(" ") ?? [];

  expect(empty.placeholder).toBe("••••••••••••");
  expect(said.map((id) => document.getElementById(id)?.textContent)).toContain("Saved");
  expect(document.querySelector("button")).toBeNull();

  const typed = drawn("new-key");
  const reveal = document.querySelector("button");

  expect(reveal?.getAttribute("aria-label")).toBe("Show");
  act(() => reveal?.click());
  expect(typed.type).toBe("text");
});
