import "../src/app/app.css";
import { PrivateName } from "@repo/panel/tasks/private-name";
import { Toolbar, ToolbarBadge } from "@repo/ui";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

const NAME = "Chief of Staff";
const CENTERED_WITHIN = 0.1;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

function measured(children: ReactNode, mark: string) {
  const place = document.body.appendChild(document.createElement("div"));
  const root = createRoot(place);

  onTestFinished(() => {
    act(() => root.unmount());
    place.remove();
  });
  act(() => root.render(children));
  const name = place.querySelector(".ui-one-line");
  const drawn = place.querySelector(mark)?.getBoundingClientRect();

  if (name === null || drawn === undefined) throw new Error("Nothing drawn to measure");
  const capital = name.appendChild(document.createElement("span"));
  capital.style.cssText = "display: inline-block; height: 1cap";
  const capitals = capital.getBoundingClientRect();

  return {
    offCenter: Math.abs(drawn.top + drawn.height / 2 - (capitals.top + capitals.height / 2)),
    belowBaseline: drawn.bottom - capitals.bottom,
  };
}

test("a toolbar's badge centers on its title's capitals", () => {
  const bar = h(Toolbar, { title: NAME, tag: h(ToolbarBadge, null, "Only you") });

  expect(measured(bar, ".ui-badge").offCenter).toBeLessThan(CENTERED_WITHIN);
});

test("a private Manager's lock centers on its name's capitals and ends near their baseline", () => {
  const lock = measured(h(PrivateName, { lock: "Only you", children: NAME }), ".private-mark");

  expect(lock.offCenter).toBeLessThan(CENTERED_WITHIN);
  expect(lock.belowBaseline).toBeLessThan(1);
});
