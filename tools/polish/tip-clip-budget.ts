import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { ThemedTipClip } from "../../packages/panel/src/tips/tip-clips.ts";
import { THEMES, type Theme } from "./driver.ts";
import { REPOSITORY_ROOT } from "./see-fixture.ts";
import type { TipRecipe } from "./tip-recipes.ts";

export const TIP_CLIPS_DIR = path.join(REPOSITORY_ROOT, "artifacts", "tip-clips");

export const TIP_CLIPS_LEGACY_DIR = path.join(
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

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function recipeProblems(recipes: readonly TipRecipe[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const recipe of recipes) {
    if (seen.has(recipe.id)) problems.push(`tip recipe "${recipe.id}" is listed twice`);
    seen.add(recipe.id);

    if (recipe.seconds < TIP_CLIP.MIN_SECONDS || recipe.seconds > TIP_CLIP.MAX_SECONDS) {
      problems.push(
        `tip recipe "${recipe.id}" runs ${recipe.seconds} s; a clip runs ${TIP_CLIP.MIN_SECONDS}–${TIP_CLIP.MAX_SECONDS} s`,
      );
    }
  }

  return problems;
}

export function tipClipProblems(recipes: readonly TipRecipe[], dir: string): readonly string[] {
  const problems = recipeProblems(recipes);
  const expected = new Set<string>();

  for (const recipe of recipes) {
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

export function tipClipManifestProblems(
  recipes: readonly TipRecipe[],
  clips: Readonly<Partial<Record<string, ThemedTipClip>>>,
  cdnPrefix: string,
  legacyDir: string,
): readonly string[] {
  const problems = recipeProblems(recipes);
  const escapedPrefix = escapeRegExp(cdnPrefix);
  const expected = new Set<string>();

  if (existsSync(legacyDir)) {
    for (const file of readdirSync(legacyDir)) {
      problems.push(
        `${path.relative(REPOSITORY_ROOT, path.join(legacyDir, file))} must not be committed; upload tip clips with \`pnpm tips:clips --upload\``,
      );
    }
  }

  for (const recipe of recipes) {
    expected.add(recipe.id);
    const entry = clips[recipe.id];

    if (entry === undefined) {
      problems.push(
        `tip "${recipe.id}" is missing from packages/panel/src/tips/tip-clips.ts; run \`pnpm tips:clips --upload ${recipe.id}\``,
      );
      continue;
    }

    for (const theme of THEMES) {
      const themed = entry[theme];

      const videoPattern = new RegExp(
        `^${escapedPrefix}${escapeRegExp(recipe.id)}\\.${theme}\\.[0-9a-f]{12}\\.${TIP_CLIP_KIND.VIDEO}$`,
      );

      const posterPattern = new RegExp(
        `^${escapedPrefix}${escapeRegExp(recipe.id)}\\.${theme}\\.[0-9a-f]{12}\\.${TIP_CLIP_KIND.POSTER}$`,
      );

      if (!videoPattern.test(themed.src)) {
        problems.push(
          `tip "${recipe.id}" (${theme}) src is not a content-hashed CDN URL: ${themed.src}`,
        );
      }

      if (!posterPattern.test(themed.poster)) {
        problems.push(
          `tip "${recipe.id}" (${theme}) poster is not a content-hashed CDN URL: ${themed.poster}`,
        );
      }
    }
  }

  for (const id of Object.keys(clips)) {
    if (!expected.has(id)) {
      problems.push(
        `tip "${id}" in packages/panel/src/tips/tip-clips.ts belongs to no tip recipe in tools/polish/tip-recipes.ts`,
      );
    }
  }

  return problems;
}
