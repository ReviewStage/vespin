import { describe, expect, it } from "vitest";
import { cutMiddle, cutText } from "./text-cut.js";

describe("cutText", () => {
  it("drops the space left before the ellipsis when asked to trim", () => {
    expect(cutText("one two three", 5, { trimEnd: true })).toBe("one…");
    expect(cutText("one two three", 5)).toBe("one …");
  });

  it("leaves text within the bound alone", () => {
    expect(cutText("one two", 7, { trimEnd: true })).toBe("one two");
  });
});

describe("cutMiddle", () => {
  it("keeps both ends within the bound and counts what it omitted", () => {
    const cut = cutMiddle(`start${"x".repeat(1_000)}end`, 100);

    const [, head = "", omitted, tail = ""] =
      /^(.*)…\[(\d+) characters omitted\]…(.*)$/u.exec(cut) ?? [];

    expect(cut.length).toBeLessThanOrEqual(100);
    expect(head.startsWith("start") && tail.endsWith("end")).toBe(true);
    expect(head.length + Number(omitted) + tail.length).toBe(1_008);
  });

  it("never splits a surrogate pair at either cut", () => {
    for (const text of ["😀".repeat(500), `a${"😀".repeat(500)}`, `${"😀".repeat(500)}a`]) {
      for (const bound of [100, 101, 102, 103]) {
        expect(cutMiddle(text, bound)).not.toMatch(/[\uD800-\uDFFF]/u);
      }
    }
  });

  it("leaves text within the bound alone", () => {
    expect(cutMiddle("one two", 7)).toBe("one two");
  });
});
