import "../src/styles.css";
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { page } from "vitest/browser";
import { SiteFrame } from "../src/landing/site-frame";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiTheme: "dark" });

test.each([
  ["a phone", 390, 844],
  ["a desktop", 1280, 800],
])(
  "the scrolled site bar covers the top edge from side to side on %s",
  async (_, width, height) => {
    await page.viewport(width, height);
    document.body.style.margin = "0";
    const root = createRoot(document.body.appendChild(document.createElement("div")));

    onTestFinished(() => root.unmount());
    root.render(h(SiteFrame, { bar: "Vespin", children: h("div", { style: { height: 4000 } }) }));
    await expect.poll(() => document.querySelector("header")).not.toBeNull();

    window.scrollTo(0, 1000);
    await expect.poll(() => document.querySelector("header")?.dataset.floating).toBe("true");

    const bar = document.querySelector("header > div");
    await Promise.all(bar?.getAnimations().map(({ finished }) => finished) ?? []);

    const { top, left, right } = bar?.getBoundingClientRect() ?? new DOMRect();

    expect({ top, left, right }).toEqual({
      top: 0,
      left: 0,
      right: document.documentElement.clientWidth,
    });
  },
);
