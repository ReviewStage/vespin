import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Pagination } from "./pagination.js";

function strip(current: number, count: number): string {
  const step = (page: number) =>
    page < 1 || page > count ? undefined : { href: `#${page}`, label: `Page ${page}` };

  const markup = renderToStaticMarkup(
    createElement(Pagination, {
      label: "Pages",
      previous: step(current - 1),
      next: step(current + 1),
      pages: { current, count, href: (page) => `#${page}` },
    }),
  );

  return markup
    .replace(/<span[^>]*aria-current="page"[^>]*>(\d+)<\/span>/, "[$1] ")
    .replace(/<\/(?:a|span)>/g, " ")
    .replace(/<[^>]+>/g, "")
    .trim();
}

test("a long run keeps its slots and elides only what it leaves out", () => {
  expect(strip(1, 21)).toBe("← [1] 2 3 4 5 … 21 →");
  expect(strip(4, 21)).toBe("← 1 2 3 [4] 5 … 21 →");
  expect(strip(5, 21)).toBe("← 1 … 4 [5] 6 … 21 →");
  expect(strip(17, 21)).toBe("← 1 … 16 [17] 18 … 21 →");
  expect(strip(18, 21)).toBe("← 1 … 17 [18] 19 20 21 →");
  expect(strip(21, 21)).toBe("← 1 … 17 18 19 20 [21] →");

  const slots = Array.from({ length: 21 }, (_, index) => strip(index + 1, 21).split(" ").length);
  expect(new Set(slots)).toEqual(new Set([9]));
});

test("a run that fits shows every page", () => {
  expect(strip(4, 7)).toBe("← 1 2 3 [4] 5 6 7 →");
  expect(strip(1, 2)).toBe("← [1] 2 →");
});
