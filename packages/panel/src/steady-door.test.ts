// @vitest-environment jsdom

import { TERM } from "@repo/features/words";
import { act, createElement, Suspense, startTransition, use } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useChosenOf } from "./desktop/tasks-selection.js";
import { useSteadyDoor, useSteadyDoors } from "./steady-door.js";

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

  expect(drawn.at(-1)?.region.task).toBe(task);
});

test("a door called while a newer draw is suspended runs the function last on screen", async () => {
  const waiting = new Promise<never>(() => undefined);
  const doors: (() => string)[] = [];

  function Named({ name, held }: { name: string; held: boolean }): null {
    doors.push(useSteadyDoor(() => name));

    if (held) use(waiting);

    return null;
  }

  const draw = (name: string, held: boolean) =>
    root?.render(createElement(Suspense, null, createElement(Named, { name, held })));

  root = createRoot(document.createElement("div"));
  await act(async () => draw("on screen", false));
  await act(async () => startTransition(() => draw("never shown", true)));

  expect(doors.length).toBeGreaterThan(1);
  expect(doors[0]?.()).toBe("on screen");
});

test("a chosen row draws the acts of the selection it is drawn with", () => {
  const drawn: (string | undefined)[] = [];

  function Row({ selected }: { selected: readonly string[] }): null {
    const acts = [{ label: selected.join(), onAct: () => undefined }];
    drawn.push(useChosenOf(new Set(selected), TERM.TASK, acts)("invites")?.acts()[0]?.label);

    return null;
  }

  root = createRoot(document.createElement("div"));
  act(() => root?.render(createElement(Row, { selected: ["invites", "billing"] })));
  act(() => root?.render(createElement(Row, { selected: ["invites", "search"] })));

  expect(drawn.at(-1)).toBe("invites,search");
});
