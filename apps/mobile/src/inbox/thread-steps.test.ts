import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  handThreadOrder,
  type ThreadSteps,
  type ThreadStepsProps,
  threadSteps,
  WithThreadSteps,
} from "./thread-steps.js";

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps using the handed order without mounting the listing fallback", async () => {
  const id = "selected";
  const order = ["previous", id, "next"];
  handThreadOrder(id, order);

  function Fallback(): never {
    throw new Error("The listing is not needed when opening from a handed order");
  }

  let steps: ThreadSteps | undefined;

  const screen = () =>
    createElement(WithThreadSteps, {
      id,
      fallback: Fallback,
      draw: (value) => {
        steps = value;

        return null;
      },
    });

  let root: ReturnType<typeof create> | undefined;

  await act(async () => {
    root = create(screen());
  });
  expect(steps).toEqual({ order, previous: "previous", next: "next" });
  expect(steps?.order).toBe(order);

  await act(async () => root?.update(screen()));
  expect(steps?.order).toBe(order);

  await act(async () => root?.unmount());
});

it.each([
  { id: "direct-link", handed: undefined },
  { id: "empty-order", handed: [] },
  { id: "missing-from-order", handed: ["other-thread"] },
])("uses the shown listing when $id has no matching handed order", async ({ id, handed }) => {
  if (handed !== undefined) handThreadOrder(id, handed);

  const order = ["previous", id, "next"];
  let shown: ThreadSteps | undefined;

  function Fallback({ id, draw }: ThreadStepsProps) {
    return draw(threadSteps(id, order));
  }

  let root: ReturnType<typeof create> | undefined;

  await act(async () => {
    root = create(
      createElement(WithThreadSteps, {
        id,
        fallback: Fallback,
        draw: (steps) => {
          shown = steps;

          return null;
        },
      }),
    );
  });

  expect(shown).toEqual({ order, previous: "previous", next: "next" });

  await act(async () => root?.unmount());
});
