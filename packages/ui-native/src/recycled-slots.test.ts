import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

/** The slot ids the app patches into `@expo/ui`'s recycler (`patches/@expo__ui@58.0.27.patch`), which its package exports no door to. */
type AssignSlotIds = (
  previousIds: ReadonlyMap<string, number>,
  windowKeys: readonly string[],
) => Map<string, number>;

/** The patched recycler's window module, read from the installed package. */
async function recyclerWindow(): Promise<{ readonly assignSlotIds: AssignSlotIds }> {
  const root = dirname(createRequire(import.meta.url).resolve("@expo/ui/package.json"));

  return import(pathToFileURL(join(root, "build/recycling/window.js")).href);
}

describe("the recycler's slots", () => {
  it("keeps each item that only shifts, as one lands above it, in the slot it held", async () => {
    const { assignSlotIds } = await recyclerWindow();

    const before = new Map([
      ["a", 0],
      ["b", 1],
      ["c", 2],
      ["d", 3],
    ]);

    // A task landing at the top shifts every row under it one place down, and the last leaves the window.
    const after = assignSlotIds(before, ["x", "a", "b", "c"]);

    expect(Object.fromEntries(after)).toEqual({ a: 0, b: 1, c: 2, x: 3 });
  });

  it("keeps a surviving item's slot as the pool shrinks under it, even past the new size", async () => {
    const { assignSlotIds } = await recyclerWindow();

    const landed = assignSlotIds(
      new Map([
        ["b", 0],
        ["c", 1],
      ]),
      ["ask", "b", "c"],
    );

    // The bottom card goes, so the pool holds two, while the ask that landed in slot 2 stays first.
    const after = assignSlotIds(landed, ["ask", "b"]);

    expect(landed.get("ask")).toBe(2);
    expect(Object.fromEntries(after)).toEqual({ ask: 2, b: 0 });
  });
});
