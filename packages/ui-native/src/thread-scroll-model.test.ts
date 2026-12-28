import { describe, expect, it } from "vitest";
import {
  fromEndOf,
  openedPin,
  PINNED_REACH,
  pinnedToEnd,
  pinOnPhase,
  SCROLL_PHASE,
  sizeChangeAnchor,
  THREAD_ANCHOR,
  threadOpening,
} from "./thread-scroll-model.js";

describe("a thread's hold on its newest message", () => {
  it("lets go of the end the moment the reader touches the thread, while its messages still load", () => {
    const opened = openedPin(true);
    expect(sizeChangeAnchor(opened, false)).toBe(THREAD_ANCHOR.BOTTOM);

    const touched = pinOnPhase(opened, SCROLL_PHASE.TRACKING, 0);
    expect(sizeChangeAnchor(touched, false)).toBe(THREAD_ANCHOR.TOP);

    const dragged = pinOnPhase(opened, SCROLL_PHASE.INTERACTING, 0);
    expect(sizeChangeAnchor(dragged, false)).toBe(THREAD_ANCHOR.TOP);

    const flung = pinOnPhase(dragged, SCROLL_PHASE.DECELERATING, PINNED_REACH * 4);
    expect(sizeChangeAnchor(flung, false)).toBe(THREAD_ANCHOR.TOP);
  });

  it("holds the end again only where the reader's own scroll settles at it", () => {
    const dragged = pinOnPhase(openedPin(true), SCROLL_PHASE.INTERACTING, 0);

    const away = pinOnPhase(dragged, SCROLL_PHASE.IDLE, PINNED_REACH + 1);
    expect(sizeChangeAnchor(away, false)).toBe(THREAD_ANCHOR.TOP);

    const back = pinOnPhase(pinOnPhase(away, SCROLL_PHASE.INTERACTING, 0), SCROLL_PHASE.IDLE, 0);
    expect(sizeChangeAnchor(back, false)).toBe(THREAD_ANCHOR.BOTTOM);
  });

  it("keeps the end through settles and scrolls the thread makes itself while its messages load", () => {
    const opened = openedPin(true);

    const loading = pinOnPhase(
      pinOnPhase(opened, SCROLL_PHASE.ANIMATING, PINNED_REACH * 4),
      SCROLL_PHASE.IDLE,
      PINNED_REACH * 4,
    );

    expect(sizeChangeAnchor(loading, false)).toBe(THREAD_ANCHOR.BOTTOM);
  });

  it("opens let go where it opens on one message, and holds the end again after a jump to the latest", () => {
    const focused = openedPin(false);
    expect(sizeChangeAnchor(focused, false)).toBe(THREAD_ANCHOR.TOP);
    expect(sizeChangeAnchor(pinnedToEnd(), false)).toBe(THREAD_ANCHOR.BOTTOM);
  });

  it("keeps the reader's place from the end while earlier messages land above them", () => {
    const away = pinOnPhase(
      pinOnPhase(openedPin(true), SCROLL_PHASE.INTERACTING, 0),
      SCROLL_PHASE.IDLE,
      PINNED_REACH * 10,
    );

    expect(sizeChangeAnchor(away, true)).toBe(THREAD_ANCHOR.BOTTOM);
  });

  it("counts the room under the content's bottom inset as distance from the end", () => {
    const at = {
      contentHeight: 1000,
      containerHeight: 600,
      contentOffsetY: 400 - PINNED_REACH + 10,
      contentInsets: { bottom: 34 },
    };

    expect(fromEndOf(at)).toBeGreaterThan(PINNED_REACH);

    const settled = pinOnPhase(
      pinOnPhase(openedPin(true), SCROLL_PHASE.INTERACTING, 0),
      SCROLL_PHASE.IDLE,
      fromEndOf(at),
    );

    expect(sizeChangeAnchor(settled, false)).toBe(THREAD_ANCHOR.TOP);
  });

  it("gives back the hold it had when a touch lifts without a drag", () => {
    const tapped = (opened: boolean) =>
      pinOnPhase(pinOnPhase(openedPin(opened), SCROLL_PHASE.TRACKING, 0), SCROLL_PHASE.IDLE, 0);

    expect(sizeChangeAnchor(tapped(false), false)).toBe(THREAD_ANCHOR.TOP);
    expect(sizeChangeAnchor(tapped(true), false)).toBe(THREAD_ANCHOR.BOTTOM);
  });
});

describe("where a thread opens", () => {
  const messages = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("opens with the message it was opened for at the top, let go of the end", () => {
    const opening = threadOpening(messages, "b");

    expect(opening).toMatchObject({ at: "b", anchor: THREAD_ANCHOR.TOP });
    expect(sizeChangeAnchor(opening.pin, false)).toBe(THREAD_ANCHOR.TOP);
  });

  it("opens held to its newest message where it was opened for none", () => {
    const opening = threadOpening(messages, undefined);

    expect(opening).toMatchObject({ at: undefined, anchor: THREAD_ANCHOR.BOTTOM });
    expect(sizeChangeAnchor(opening.pin, false)).toBe(THREAD_ANCHOR.BOTTOM);
  });

  it("opens at its end, let go of it, while the message it was opened for is still to load", () => {
    const opening = threadOpening(messages, "older");

    expect(opening).toMatchObject({ at: undefined, anchor: THREAD_ANCHOR.BOTTOM });
    expect(sizeChangeAnchor(opening.pin, false)).toBe(THREAD_ANCHOR.TOP);
  });
});
