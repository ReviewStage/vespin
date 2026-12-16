import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { THEMES, type Theme } from "./driver.ts";
import { REPOSITORY_ROOT } from "./see-fixture.ts";
import type { TipRecipe } from "./tip-recipes.ts";

export const TIP_CLIPS_DIR = path.join(
  REPOSITORY_ROOT,
  "packages",
  "panel",
  "src",
  "tips",
  "clips",
);

export const TIP_CLIP = {
  WIDTH: 480,
  HEIGHT: 300,
  FPS: 24,
  MIN_SECONDS: 4,
  MAX_SECONDS: 8,
} as const;

export const TIP_CLIP_KIND = { VIDEO: "mp4", POSTER: "webp" } as const;

export type TipClipKind = (typeof TIP_CLIP_KIND)[keyof typeof TIP_CLIP_KIND];

export const TIP_CLIP_BUDGET_BYTES: Readonly<Record<TipClipKind, number>> = {
  [TIP_CLIP_KIND.VIDEO]: 300 * 1024,
  [TIP_CLIP_KIND.POSTER]: 30 * 1024,
};

export function tipClipFile(id: string, theme: Theme, kind: TipClipKind): string {
  return `${id}.${theme}.${kind}`;
}

function kilobytes(bytes: number): string {
  return `${Math.ceil(bytes / 1024)} KB`;
}

export function tipClipProblems(recipes: readonly TipRecipe[], dir: string): readonly string[] {
  const problems: string[] = [];
  const expected = new Set<string>();
  const seen = new Set<string>();

  for (const recipe of recipes) {
    if (seen.has(recipe.id)) problems.push(`tip recipe "${recipe.id}" is listed twice`);
    seen.add(recipe.id);

    if (recipe.seconds < TIP_CLIP.MIN_SECONDS || recipe.seconds > TIP_CLIP.MAX_SECONDS) {
      problems.push(
        `tip recipe "${recipe.id}" runs ${recipe.seconds} s; a clip runs ${TIP_CLIP.MIN_SECONDS}–${TIP_CLIP.MAX_SECONDS} s`,
      );
    }

    for (const theme of THEMES) {
      for (const kind of Object.values(TIP_CLIP_KIND)) {
        const file = tipClipFile(recipe.id, theme, kind);
        const full = path.join(dir, file);
        expected.add(file);

        if (!existsSync(full)) {
          problems.push(`${file} is missing: record it with \`pnpm tips:clips ${recipe.id}\``);
          continue;
        }

        const { size } = statSync(full);
        const budget = TIP_CLIP_BUDGET_BYTES[kind];

        if (size > budget) {
          problems.push(`${file} is ${kilobytes(size)}, over its ${kilobytes(budget)} budget`);
        }
      }
    }
  }

  if (existsSync(dir)) {
    for (const file of readdirSync(dir)) {
      if (!expected.has(file)) {
        problems.push(`${file} belongs to no tip recipe in tools/polish/tip-recipes.ts`);
      }
    }
  }

  return problems;
}
