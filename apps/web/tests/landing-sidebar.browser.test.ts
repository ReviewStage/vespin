import "../src/app/app.css";
import "../src/landing/landing.css";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, onTestFinished, test } from "vitest";
import { DESKTOP_PLACE, DesktopSidebar, MANAGER } from "../src/landing/landing-desktop";

const RING = 1;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

function prerenderedSidebar(): HTMLElement {
  const place = document.body.appendChild(document.createElement("div"));

  onTestFinished(() => place.remove());
  place.style.width = "264px";
  place.innerHTML = renderToStaticMarkup(
    h(DesktopSidebar, { place: DESKTOP_PLACE.MANAGER, manager: MANAGER.CHIEF }),
  );

  for (const styled of place.querySelectorAll("[style]")) styled.removeAttribute("style");

  return place;
}

function box(within: Element, selector: string): DOMRect {
  const found = within.querySelector(selector);

  if (found === null) throw new Error(`Nothing drawn for ${selector}`);

  return found.getBoundingClientRect();
}

test("prerendered branch lines run under their manager's face with style attributes dropped", () => {
  const sidebar = prerenderedSidebar();
  const face = box(sidebar, ".ui-manager-face");

  const lines = [...sidebar.querySelectorAll(".ui-list-row-lineage")].map(
    (line) => line.getBoundingClientRect().left,
  );

  expect(lines.length).toBeGreaterThan(1);
  expect(new Set(lines).size).toBe(1);
  expect(lines[0]).toBeGreaterThan(face.left);
  expect(lines[0]).toBeLessThan(face.right);
});

test("the sidebar leaves the current row's ring room on both sides", () => {
  const sidebar = prerenderedSidebar();
  const body = box(sidebar, ".ui-landing-sidebar-body");
  const row = box(sidebar, '.ui-list-row[data-current="true"]');

  expect(row.left - body.left).toBeGreaterThanOrEqual(RING);
  expect(body.right - row.right).toBeGreaterThanOrEqual(RING);
});
