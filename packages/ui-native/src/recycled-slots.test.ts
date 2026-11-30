import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

/** The slot assignment the app patches into `@expo/ui`'s recycler (`patches/@expo__ui@58.0.27.patch`), which its package exports no door to. */
type KeyedSlotIndices = (
  previousSlotKeys: readonly (string | undefined)[],
  start: number,
  capacity: number,
  itemKeys: readonly string[],
) => { readonly indices: readonly number[]; readonly slotKeys: readonly string[] };

/** The patched recycler's window module, read from the installed package. */
async function recyclerWindow(): Promise<{ readonly getKeyedSlotIndices: KeyedSlotIndices }> {
  const root = dirname(createRequire(import.meta.url).resolve("@expo/ui/package.json"));

  return import(pathToFileURL(join(root, "build/recycling/window.js")).href);
}

describe("the recycler's slots", () => {
  it("keeps each item that only shifts, as one lands above it, in the slot it held", async () => {
    const { getKeyedSlotIndices } = await recyclerWindow();
    const before = getKeyedSlotIndices([], 0, 4, ["a", "b", "c", "d"]);

    // A thread moving to the top shifts every row under it one place down.
    const after = getKeyedSlotIndices(before.slotKeys, 0, 4, ["x", "a", "b", "c", "d"]);

    expect(before.slotKeys).toEqual(["a", "b", "c", "d"]);
    expect(after.slotKeys).toEqual(["a", "b", "c", "x"]);
    expect(after.indices).toEqual([1, 2, 3, 0]);
  });
});
