import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { RUN_PROFILE } from "../../packages/host/src/app-state.ts";
import { temporaryDirectory } from "../../packages/wire/src/testing/temporary-directory.ts";
import { tipClipManifestProblems, tipClipProblems } from "./tip-clip-budget.ts";
import type { TipRecipe } from "./tip-recipes.ts";

const RECIPE: TipRecipe = {
  id: "sample",
  profile: RUN_PROFILE.PERSON,
  steps: ["press ControlOrMeta+K"],
  crop: "main",
  focus: { width: 520, left: 0, top: 0 },
  seconds: 6,
};

const CDN_PREFIX = "https://example.public.blob.vercel-storage.com/tip-clips/";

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

describe("tipClipManifestProblems", () => {
  test("passes a valid CDN manifest with no committed binaries", async (t) => {
    const legacyDir = path.join(await temporaryDirectory(t, "tip-clips-legacy"), "absent");

    expect(
      tipClipManifestProblems(
        [RECIPE],
        {
          sample: {
            light: {
              src: `${CDN_PREFIX}sample.light.0123456789ab.mp4`,
              poster: `${CDN_PREFIX}sample.light.abcdef012345.webp`,
            },
            dark: {
              src: `${CDN_PREFIX}sample.dark.112233445566.mp4`,
              poster: `${CDN_PREFIX}sample.dark.665544332211.webp`,
            },
          },
        },
        CDN_PREFIX,
        legacyDir,
      ),
    ).toEqual([]);
  });

  test("flags committed binaries, invalid CDN URLs, and stray manifest entries", async (t) => {
    const legacyDir = await temporaryDirectory(t, "tip-clips-legacy");
    write(legacyDir, "sample.light.mp4", 1);

    const problems = tipClipManifestProblems(
      [RECIPE],
      {
        sample: {
          light: {
            src: `${CDN_PREFIX}sample.light.mp4`,
            poster: `${CDN_PREFIX}sample.light.abcdef012345.webp`,
          },
          dark: {
            src: `${CDN_PREFIX}sample.dark.112233445566.mp4`,
            poster: `${CDN_PREFIX}sample.dark.665544332211.webp`,
          },
        },
        gone: {
          light: {
            src: `${CDN_PREFIX}gone.light.0123456789ab.mp4`,
            poster: `${CDN_PREFIX}gone.light.abcdef012345.webp`,
          },
          dark: {
            src: `${CDN_PREFIX}gone.dark.112233445566.mp4`,
            poster: `${CDN_PREFIX}gone.dark.665544332211.webp`,
          },
        },
      },
      CDN_PREFIX,
      legacyDir,
    );

    expect(problems).toHaveLength(3);
    expect(problems[0]).toContain("sample.light.mp4 must not be committed");
    expect(problems[1]).toContain('tip "sample" (light) src is not a content-hashed CDN URL');
    expect(problems[2]).toContain('tip "gone" in packages/panel/src/tips/tip-clips.ts');
  });
});
