import "../src/styles.css";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { App } from "../src/App";

function heroTitle(width: number): HTMLElement {
  const page = document.body.appendChild(document.createElement("div"));
  page.style.width = `${width}px`;
  page.dataset.uiProfile = "web";
  page.dataset.uiTheme = "dark";
  const root = createRoot(page);

  onTestFinished(() => {
    act(() => root.unmount());
    page.remove();
  });
  act(() => root.render(h(App)));

  const title = page.querySelector("h1");

  if (title === null) throw new Error("No hero title drawn");

  return title;
}

test.each([390, 820, 1440])(
  "the hero title's words sit where plain text would at %ipx",
  (width) => {
    const title = heroTitle(width);

    for (const reveal of title.getAnimations({ subtree: true })) reveal.finish();

    const plain = document.createElement("h1");
    plain.className = title.className;
    plain.textContent = "The unified workspace for you and your agents.";
    title.after(plain);

    const range = document.createRange();
    const text = plain.firstChild;

    if (text === null) throw new Error("No plain title drawn");

    const top = plain.getBoundingClientRect().top - title.getBoundingClientRect().top;
    const words = [...title.querySelectorAll<HTMLElement>(".ui-landing-word")];
    let from = 0;

    expect(title.textContent).toBe(plain.textContent);
    expect(title.offsetHeight).toBe(plain.offsetHeight);

    for (const word of words) {
      const said = word.textContent;
      range.setStart(text, from);
      range.setEnd(text, from + said.length);
      from += said.length + 1;

      const settled = word.getBoundingClientRect();
      const drawn = range.getBoundingClientRect();
      expect(Math.abs(settled.left - drawn.left)).toBeLessThan(1);
      expect(
        Math.abs(settled.top + settled.height / 2 + top - drawn.top - drawn.height / 2),
      ).toBeLessThan(1);
    }
  },
);

test("the hero title's words start in turn with no inline style, which the site's policy blocks", () => {
  const title = heroTitle(1440);
  const words = [...title.querySelectorAll(".ui-landing-word")];
  const delays = words.map((word) => Number.parseFloat(getComputedStyle(word).animationDelay));

  expect(title.querySelector("[style]")).toBeNull();
  expect(delays).toHaveLength(8);
  expect(delays).toEqual([...new Set(delays)].sort((a, b) => a - b));
});
