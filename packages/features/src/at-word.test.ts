import { describe, expect, it } from "vitest";
import { atWordAround } from "./at-word.js";

describe("atWordAround", () => {
  const longLine = "The quick brown fox jumps over the lazy dog. ".repeat(45);

  it("returns undefined on long lines without an @ mention", () => {
    expect(atWordAround(longLine, "")).toBeUndefined();
  });

  it("matches @ at the start of a line or after whitespace and ignores mid-word @", () => {
    expect(atWordAround("@alice", "")).toEqual({ query: "alice", rest: 0 });
    expect(atWordAround(`${longLine} @alice`, "son,")).toEqual({ query: "alice", rest: 3 });
    expect(atWordAround(`${longLine}foo@alice`, "")).toBeUndefined();
  });
});
