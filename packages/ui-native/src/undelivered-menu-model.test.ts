import { describe, expect, it, vi } from "vitest";
import { GLYPH } from "./glyph.js";
import { undeliveredMenu } from "./undelivered-menu-model.js";

const COPY = { label: "Copy message", symbol: GLYPH.COPY, onPress: () => undefined };

function labels(menu: ReturnType<typeof undeliveredMenu>) {
  return menu.map((group) => group.map((act) => act.label));
}

describe("undeliveredMenu", () => {
  it("holds the resend acts, the message's own acts, and Delete last", () => {
    const onRetry = vi.fn();

    const menu = undeliveredMenu(
      { why: "", newThread: false, onRetry, onEdit: vi.fn(), onDelete: vi.fn() },
      [COPY],
    );

    expect(labels(menu)).toEqual([["Try again", "Edit"], ["Copy message"], ["Delete"]]);
    expect(menu[2]?.[0]?.destructive).toBe(true);
    menu[0]?.[0]?.onPress();
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("keeps the message's own acts where the line cannot be resent", () => {
    expect(labels(undeliveredMenu({ why: "", newThread: false }, [COPY]))).toEqual([
      ["Copy message"],
    ]);
  });
});
