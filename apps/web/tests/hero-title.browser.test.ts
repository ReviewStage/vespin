import "../src/styles.css";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { App } from "../src/App";

const TITLE = "The unified workspace for you and your agents.";

async function heroWords(
  width: number,
): Promise<{ title: HTMLElement; words: readonly HTMLElement[] }> {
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

  const words = [...title.querySelectorAll<HTMLElement>("[aria-hidden] > span")];
  await vi.waitFor(() => expect(title.getAnimations({ subtree: true })).toHaveLength(8));

  return { title, words };
}

test.each([390, 820, 1440])(
  "the hero title's words settle where plain text would sit at %ipx",
  async (width) => {
    const { title, words } = await heroWords(width);

    for (const reveal of title.getAnimations({ subtree: true })) reveal.finish();

    const plain = document.createElement("h1");
    plain.className = "ui-landing-title";
    plain.textContent = TITLE;
    title.after(plain);

    const range = document.createRange();
    const text = plain.firstChild;

    if (text === null) throw new Error("No plain title drawn");

    const top = plain.getBoundingClientRect().top - title.getBoundingClientRect().top;
    let from = 0;

    expect(words.map((word) => word.textContent).join(" ")).toBe(TITLE);
    expect(title.offsetHeight).toBe(plain.offsetHeight);

    for (const word of words) {
      const said = word.textContent;
      range.setStart(text, from);
      range.setEnd(text, from + said.length);
      from += said.length + 1;

      const settled = word.getBoundingClientRect();
      const drawn = range.getBoundingClientRect();
      expect(getComputedStyle(word).opacity).toBe("1");
      expect(Math.abs(settled.left - drawn.left)).toBeLessThan(1);
      expect(
        Math.abs(settled.top + settled.height / 2 + top - drawn.top - drawn.height / 2),
      ).toBeLessThan(1);
    }
  },
);

test("the hero title's words start in turn", async () => {
  const { words } = await heroWords(1440);
  const delays = words.map((word) => Number.parseFloat(getComputedStyle(word).animationDelay));

  expect(delays).toHaveLength(8);
  expect(delays).toEqual([...new Set(delays)].sort((a, b) => a - b));
});
