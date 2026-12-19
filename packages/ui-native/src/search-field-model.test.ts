import { describe, expect, it } from "vitest";
import { type FocusRetryTimer, heldSearchField } from "./search-field-model.js";

function barInstalledLater() {
  const state = { installed: false, focused: false };
  let onFocus: () => void = () => undefined;

  const field = {
    setText: () => undefined,
    focus: () => {
      if (!state.installed) return;
      state.focused = true;
      onFocus();
    },
  };

  return { state, field, hear: (listener: () => void) => (onFocus = listener) };
}

function manualTimer() {
  const waiting = new Set<() => void>();

  const after: FocusRetryTimer = (run) => {
    waiting.add(run);

    return () => waiting.delete(run);
  };

  const elapse = () => {
    const due = [...waiting];
    waiting.clear();

    for (const run of due) run();
  };

  return { after, elapse, pending: () => waiting.size };
}

describe("heldSearchField focusOnArrival", () => {
  it("focuses a bar that UIKit installs only after the first try", () => {
    const bar = barInstalledLater();
    const held = heldSearchField<typeof bar.field>("");
    bar.hear(held.focusLanded);
    held.current = bar.field;
    const timer = manualTimer();

    held.focusOnArrival(timer.after);
    expect(bar.state.focused).toBe(false);

    bar.state.installed = true;
    timer.elapse();

    expect(bar.state.focused).toBe(true);
    expect(timer.pending()).toBe(0);
  });

  it("leaves a field the member already focused once alone on a later arrival", () => {
    const bar = barInstalledLater();
    const held = heldSearchField<typeof bar.field>("");
    bar.state.installed = true;
    held.current = bar.field;
    held.focusLanded();
    const timer = manualTimer();

    held.focusOnArrival(timer.after);

    expect(bar.state.focused).toBe(false);
    expect(timer.pending()).toBe(0);
  });

  it("gives up once the screen stops asking", () => {
    const bar = barInstalledLater();
    const held = heldSearchField<typeof bar.field>("");
    held.current = bar.field;
    const timer = manualTimer();

    const stop = held.focusOnArrival(timer.after);
    stop();
    bar.state.installed = true;
    timer.elapse();

    expect(bar.state.focused).toBe(false);
  });
});
