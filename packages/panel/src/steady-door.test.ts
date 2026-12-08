// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { useSteadyDoors } from "./steady-door.js";

interface Opened {
  readonly region: { readonly kind: string; readonly task?: { readonly id: string } };
  readonly onOpen: () => void;
}

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function Steady({ value, drawn }: { value: Opened; drawn: Opened[] }): null {
  drawn.push(useSteadyDoors(value));

  return null;
}

test("a record with no door in it comes back as the very record handed in, after its place held another", () => {
  root = createRoot(document.createElement("div"));
  const drawn: Opened[] = [];
  const task = { id: "task-invites" };

  const draw = (region: Opened["region"]) =>
    act(() =>
      root?.render(createElement(Steady, { value: { region, onOpen: () => undefined }, drawn })),
    );

  draw({ kind: "ready", task });
  draw({ kind: "reading" });
  draw({ kind: "ready", task });

  assert.equal(drawn.at(-1)?.region.task, task);
});
