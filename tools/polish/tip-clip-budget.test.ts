import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { RUN_PROFILE } from "../../packages/host/src/app-state.ts";
import { temporaryDirectory } from "../../packages/wire/src/testing/temporary-directory.ts";
import { tipClipProblems } from "./tip-clip-budget.ts";
import type { TipRecipe } from "./tip-recipes.ts";

const RECIPE: TipRecipe = {
  id: "sample",
  profile: RUN_PROFILE.PERSON,
  steps: ["press ControlOrMeta+K"],
  crop: "main",
  seconds: 6,
};

function write(dir: string, file: string, kilobytes: number): void {
  writeFileSync(path.join(dir, file), Buffer.alloc(kilobytes * 1024));
}

describe("tipClipProblems", () => {
  test("passes a recipe with both themes' clips and posters within budget", async (t) => {
    const dir = await temporaryDirectory(t, "tip-clips");

    for (const theme of ["light", "dark"]) {
      write(dir, `sample.${theme}.mp4`, 300);
      write(dir, `sample.${theme}.webp`, 30);
    }

    expect(tipClipProblems([RECIPE], dir)).toEqual([]);
  });

  test("names missing files, files over budget, strays, and clips outside 4–8 s", async (t) => {
    const dir = await temporaryDirectory(t, "tip-clips");
    write(dir, "sample.light.mp4", 301);
    write(dir, "sample.light.webp", 31);
    write(dir, "sample.dark.mp4", 10);
    write(dir, "gone.dark.mp4", 10);

    expect(tipClipProblems([{ ...RECIPE, seconds: 9 }], dir)).toEqual([
      'tip recipe "sample" runs 9 s; a clip runs 4–8 s',
      "sample.light.mp4 is 301 KB, over its 300 KB budget",
      "sample.light.webp is 31 KB, over its 30 KB budget",
      "sample.dark.webp is missing: record it with `pnpm tips:clips sample`",
      "gone.dark.mp4 belongs to no tip recipe in tools/polish/tip-recipes.ts",
    ]);
  });
});
