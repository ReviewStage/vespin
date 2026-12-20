import { describe, expect, it } from "vitest";
import { indexWhenSettled } from "./task-list-following.js";

function seamsAt(answered: boolean) {
  let now = 0;
  let timers: { at: number; fire: () => void }[] = [];
  let idle: (() => void)[] = [];
  const moves = new Set<() => void>();

  return {
    seams: {
      answered: () => answered,
      hearAnswer: () => () => undefined,
      hearMoves: (heard: () => void) => {
        moves.add(heard);

        return () => moves.delete(heard);
      },
      after: (ms: number, then: () => void) => {
        const timer = { at: now + ms, fire: then };
        timers.push(timer);

        return () => {
          timers = timers.filter((each) => each !== timer);
        };
      },
      whenIdle: (then: () => void) => {
        idle.push(then);

        return () => {
          idle = idle.filter((each) => each !== then);
        };
      },
    },
    move: () => {
      for (const heard of [...moves]) heard();
    },
    advance: (ms: number) => {
      now += ms;
      const due = timers.filter((timer) => timer.at <= now);
      timers = timers.filter((timer) => timer.at > now);

      for (const timer of due) timer.fire();
    },
    runIdle: () => {
      const waiting = idle;
      idle = [];

      for (const then of waiting) then();
    },
  };
}

function counted(indexes: number) {
  let built = 0;

  return {
    index: () => {
      built += 1;

      return built < indexes;
    },
    built: () => built,
  };
}

describe("indexWhenSettled", () => {
  it("builds one index per idle slot once the answered list has been quiet", () => {
    const clock = seamsAt(true);
    const indexes = counted(3);
    indexWhenSettled(indexes.index, clock.seams);

    clock.advance(500);
    clock.move();
    clock.advance(900);
    clock.runIdle();
    expect(indexes.built()).toBe(0);

    clock.advance(100);
    clock.runIdle();
    clock.runIdle();
    expect(indexes.built()).toBe(2);
    clock.runIdle();
    clock.runIdle();
    expect(indexes.built()).toBe(3);
  });

  it("builds by the fallback when the list never goes quiet", () => {
    const clock = seamsAt(true);
    const indexes = counted(3);
    indexWhenSettled(indexes.index, clock.seams);

    for (let at = 0; at < 30_000; at += 500) {
      clock.move();
      clock.advance(500);
    }

    for (let slot = 0; slot < 3; slot += 1) clock.runIdle();
    expect(indexes.built()).toBe(3);
  });

  it("builds by the fallback when the list is never answered", () => {
    const clock = seamsAt(false);
    const indexes = counted(3);
    indexWhenSettled(indexes.index, clock.seams);

    clock.advance(29_999);
    clock.runIdle();
    expect(indexes.built()).toBe(0);

    clock.advance(1);

    for (let slot = 0; slot < 3; slot += 1) clock.runIdle();
    expect(indexes.built()).toBe(3);
  });
});
