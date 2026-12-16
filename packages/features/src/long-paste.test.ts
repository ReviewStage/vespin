import { describe, expect, it } from "vitest";
import { longPasteIn } from "./long-paste.js";

describe("longPasteIn", () => {
  const base = "The quick brown fox jumps over the lazy dog. ".repeat(45);

  it("ignores single-character appends and backspaces on long messages", () => {
    expect(longPasteIn(base, `${base}a`)).toBeUndefined();
    expect(longPasteIn(base, base.slice(0, -1))).toBeUndefined();
  });

  it("extracts a 4000-character paste appended to a long message", () => {
    const pasted = "x".repeat(4_000);
    const found = longPasteIn(base, `${base}${pasted}`);

    expect(found).toEqual({ words: pasted, kept: base });
  });

  it("extracts a 40-line paste inserted in the middle of a long message", () => {
    const pasted = "line\n".repeat(40);
    const split = 500;
    const before = base.slice(0, split);
    const after = base.slice(split);
    const found = longPasteIn(base, `${before}${pasted}${after}`);

    expect(found).toEqual({ words: pasted, kept: base });
  });
});
