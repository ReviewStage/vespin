import { readFileSync } from "node:fs";
import { Keyboard } from "react-native";
import { expect, it, vi } from "vitest";

it("loads the keyboard module as the app and the share extension launch", async () => {
  const read = vi.spyOn(Keyboard, "isVisible");
  await import("./keyboard-watch.js");
  expect(read).toHaveBeenCalledOnce();

  for (const entry of ["index.ts", "share.ts"]) {
    const source = readFileSync(new URL(`../../${entry}`, import.meta.url), "utf8");
    expect(source, entry).toContain('\nimport "./src/host/keyboard-watch.js";\n');
  }
});
