// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { Pagination, type PaginationProps } from "./pagination.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const roots: Root[] = [];

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function mount(element: React.ReactElement): void {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(element));
}

function control(name: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[aria-label="${name}"]`);

  if (found === null) throw new Error(`no ${name} drawn`);

  return found;
}

function press(name: string): void {
  act(() => {
    control(name).focus();
    control(name).click();
  });
}

function currentPage(): string | null | undefined {
  return document.querySelector('[aria-current="page"]')?.textContent;
}

function Pages({ start, ...props }: Omit<PaginationProps, "page"> & { start: number }) {
  const [page, setPage] = useState(start);

  return createElement(Pagination, { ...props, page, onPageChange: setPage });
}

test("the arrows and the numbers move the page, and focus follows a pressed number", () => {
  mount(createElement(Pages, { start: 1, pageCount: 21 }));

  press("Next page");
  expect(currentPage()).toBe("2");

  press("Page 5");
  expect(currentPage()).toBe("5");
  expect(document.activeElement).toBe(control("Page 5"));

  press("Page 21");
  press("Next page");
  expect(currentPage()).toBe("21");
});

test("pages with addresses are links, and an arrow with nowhere to go is not", () => {
  mount(createElement(Pagination, { page: 1, pageCount: 3, pageHref: (page) => `/p/${page}` }));

  expect(control("Page 3").getAttribute("href")).toBe("/p/3");
  expect(control("Next page").getAttribute("href")).toBe("/p/2");
  expect(control("Previous page").hasAttribute("href")).toBe(false);
  expect(control("Previous page").getAttribute("aria-disabled")).toBe("true");
});

test("a new page size keeps the first row on screen", () => {
  const onPageSizeChange = vi.fn();
  const onPageChange = vi.fn();
  mount(
    createElement(Pagination, {
      page: 4,
      total: 200,
      pageSize: 10,
      pageSizes: [10, 20],
      onPageChange,
      onPageSizeChange,
    }),
  );
  const select = document.querySelector("select");

  if (select === null) throw new Error("no page sizes drawn");

  act(() => {
    select.value = "20";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });

  expect(onPageSizeChange).toHaveBeenCalledWith(20);
  expect(onPageChange).toHaveBeenCalledWith(2);
});

test("nothing moves the page while rows load", () => {
  const onPageChange = vi.fn();
  mount(createElement(Pagination, { page: 2, pageCount: 9, disabled: true, onPageChange }));

  press("Next page");
  press("Page 4");

  expect(onPageChange).not.toHaveBeenCalled();
});
