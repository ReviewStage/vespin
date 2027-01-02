import { PRODUCT_SCROLL_LIST } from "@repo/features/analytics";
import { expect, it, vi } from "vitest";
import { type EndedScroll, scrollWatch } from "./scroll-watch-model.js";

const SCROLL: EndedScroll = {
  list: PRODUCT_SCROLL_LIST.FEED,
  frames: 60,
  durationMs: 1000,
  late: [],
};

function nativeWatch() {
  const heard = new Set<(scroll: EndedScroll) => void>();

  return {
    heard,
    watch: vi.fn(() => Promise.resolve()),
    addListener: (_name: "onScrollEnded", hear: (scroll: EndedScroll) => void) => {
      heard.add(hear);

      return { remove: () => void heard.delete(hear) };
    },
  };
}

it("watches a scroll only while someone hears them", () => {
  const native = nativeWatch();
  const { began, hear } = scrollWatch(() => native);
  const tag = vi.fn(() => 7);
  const told = vi.fn();

  began(PRODUCT_SCROLL_LIST.FEED, tag);
  expect(tag).not.toHaveBeenCalled();
  expect(native.watch).not.toHaveBeenCalled();

  const stop = hear(told);
  began(PRODUCT_SCROLL_LIST.FEED, tag);
  expect(native.watch.mock.calls).toEqual([[7, PRODUCT_SCROLL_LIST.FEED]]);

  for (const each of native.heard) each(SCROLL);
  expect(told.mock.calls).toEqual([[SCROLL]]);

  stop();
  began(PRODUCT_SCROLL_LIST.FEED, tag);
  expect(native.watch).toHaveBeenCalledOnce();
  expect(native.heard.size).toBe(0);
});

it("watches nothing for a list already gone", () => {
  const native = nativeWatch();
  const { began, hear } = scrollWatch(() => native);

  hear(() => undefined);
  began(PRODUCT_SCROLL_LIST.ROWS, () => undefined);
  expect(native.watch).not.toHaveBeenCalled();
});

it("does nothing where the native module is missing", () => {
  const { began, hear } = scrollWatch(() => null);
  const tag = vi.fn(() => 7);
  const stop = hear(() => undefined);

  began(PRODUCT_SCROLL_LIST.THREAD, tag);
  stop();
  expect(tag).not.toHaveBeenCalled();
});
