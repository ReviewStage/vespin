import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sharedFollows } from "./shared-follows.js";

const LINGER = 1_000;

function counted() {
  const seen = { opened: 0, released: 0 };

  return {
    seen,
    open: () => {
      seen.opened += 1;

      return () => {
        seen.released += 1;
      };
    },
  };
}

describe("sharedFollows", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens one follow for every holder of a key, and lets it go a linger after the last leaves", () => {
    const follows = sharedFollows(LINGER);
    const { seen, open } = counted();

    const first = follows("agent-a", open);
    const second = follows("agent-a", open);

    first();
    second();
    vi.advanceTimersByTime(LINGER - 1);

    expect(seen).toEqual({ opened: 1, released: 0 });

    vi.advanceTimersByTime(1);

    expect(seen).toEqual({ opened: 1, released: 1 });
  });

  it("keeps the follow when a holder comes back within the linger, as a row scrolled back does", () => {
    const follows = sharedFollows(LINGER);
    const { seen, open } = counted();

    follows("agent-a", open)();
    vi.advanceTimersByTime(LINGER / 2);
    const back = follows("agent-a", open);
    vi.advanceTimersByTime(LINGER * 2);

    expect(seen).toEqual({ opened: 1, released: 0 });

    back();
    back();
    vi.advanceTimersByTime(LINGER);

    expect(seen).toEqual({ opened: 1, released: 1 });
  });

  it("follows each key apart", () => {
    const follows = sharedFollows(LINGER);
    const { seen, open } = counted();

    follows("agent-a", open);
    follows("agent-b", open)();
    vi.advanceTimersByTime(LINGER);

    expect(seen).toEqual({ opened: 2, released: 1 });
  });
});
