// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { useHeldOrder } from "./use-held-order.js";

interface Ranked {
  readonly id: string;
  readonly rank: number;
}

const mounted: Root[] = [];

afterEach(() => {
  act(() => {
    for (const root of mounted.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

function RankedList({
  items,
  shown,
}: {
  items: readonly Ranked[];
  shown: boolean;
}): React.JSX.Element {
  const order = useHeldOrder<string, number, string>("ranked", shown, {
    sameOrder: () => true,
    inputs: [items],
    draw: (places) =>
      [...items]
        .sort(
          (one, other) => (places.get(one.id) ?? one.rank) - (places.get(other.id) ?? other.rank),
        )
        .map((item) => item.id)
        .join(" "),
    placesOf: (drawn) => new Map(drawn.split(" ").map((id, at) => [id, at] as const)),
  });

  return createElement("p", null, order);
}

test("a list that stops holding its order draws its items in their own order again", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted.push(root);

  const drawn = (items: readonly Ranked[], shown: boolean) => {
    act(() => root.render(createElement(RankedList, { items, shown })));

    return container.textContent;
  };

  assert.equal(
    drawn(
      [
        { id: "a", rank: 1 },
        { id: "b", rank: 2 },
      ],
      true,
    ),
    "a b",
  );

  const moved = [
    { id: "a", rank: 3 },
    { id: "b", rank: 2 },
  ];

  assert.equal(drawn(moved, true), "a b");
  assert.equal(drawn(moved, false), "b a");
});

function WindowedList({
  items,
  above,
}: {
  items: readonly Ranked[];
  above: number;
}): React.JSX.Element {
  const order = useHeldOrder<string, number, string>("windowed", true, {
    sameOrder: () => true,
    inputs: [items, above],
    draw: (places) =>
      items
        .map((item) => ({ id: item.id, rank: places.get(item.id) ?? item.rank }))
        .filter((item) => item.rank > above)
        .sort((one, other) => one.rank - other.rank)
        .map((item) => item.id)
        .join(" "),
    placesOf: (drawn, held) =>
      new Map(
        drawn
          .split(" ")
          .filter((id) => id !== "")
          .map(
            (id) => [id, held.get(id) ?? items.find((item) => item.id === id)?.rank ?? 0] as const,
          ),
      ),
  });

  return createElement("p", null, order);
}

test("a held item that falls out of view is drawn as it stands on the next draw", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted.push(root);

  const drawn = (items: readonly Ranked[], above: number) => {
    act(() => root.render(createElement(WindowedList, { items, above })));

    return container.textContent;
  };

  const first = [
    { id: "a", rank: 1 },
    { id: "b", rank: 4 },
  ];

  assert.equal(drawn(first, 0), "a b");

  const moved = [
    { id: "a", rank: 5 },
    { id: "b", rank: 4 },
  ];

  assert.equal(drawn(moved, 0), "a b");
  assert.equal(drawn(moved, 2), "b");
  assert.equal(drawn(moved, 2), "b a");
});
