import { describe, expect, it } from "vitest";
import { insetBeside, outlineEdge } from "./outline-edge.js";

describe("outlineEdge", () => {
  it("clears a classic scrollbar wider than the overlay clearance", () => {
    expect(outlineEdge(15)).toBe("max(15px, var(--document-outline-clearance))");
  });

  it("keeps the overlay clearance where an overlay scrollbar takes no width", () => {
    expect(outlineEdge(0)).toBe("max(0px, var(--document-outline-clearance))");
  });

  it("never reads a negative width as an edge", () => {
    expect(outlineEdge(-2)).toBe("max(0px, var(--document-outline-clearance))");
  });
});

describe("insetBeside", () => {
  it("widens only the right side of a one-value inset by the outline's room", () => {
    expect(insetBeside("48px", "32px")).toBe("48px calc(48px + 32px) 48px 48px");
  });

  it("follows the shorthand's sides for a two-value inset", () => {
    expect(insetBeside("24px 16px", "32px")).toBe("24px calc(16px + 32px) 24px 16px");
  });

  it("keeps a four-value inset's own left side", () => {
    expect(insetBeside("1px 2px 3px 4px", "32px")).toBe("1px calc(2px + 32px) 3px 4px");
  });

  it("leaves an empty inset or an empty room as it was", () => {
    expect(insetBeside("", "32px")).toBe("");
    expect(insetBeside("48px", "")).toBe("48px");
  });
});
