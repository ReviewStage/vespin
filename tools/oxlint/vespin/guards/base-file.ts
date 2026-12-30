import { execFileSync } from "node:child_process";
import { env } from "node:process";

import { Schema } from "effect";

import { type Baseline, BaselineSchema, grownBaselineEntries } from "../shared/baseline.ts";
import { isUiSurface, readUiSurfaces, UI_SURFACES_FILE } from "../shared/repository-path.ts";

export const readCounts: (text: string) => Baseline = Schema.decodeUnknownSync(
  Schema.fromJsonString(BaselineSchema),
);

export interface Ratchet {
  readonly variable: string;
  readonly name: string;
  readonly counted: string;
  readonly remedy: string;
  readonly rowsIn?: (text: string) => Baseline;
}

export function baseCommit(variable: string, root: string): string | undefined {
  const base = env[variable];
  if (base === undefined || base === "") return undefined;
  try {
    git(root, ["rev-parse", "--verify", "--quiet", `${base}^{commit}`]);
  } catch {
    throw new Error(`${variable} names ${base}, which is no commit this checkout holds`);
  }
  return base;
}

export function fileAt(root: string, commit: string, file: string): string | undefined {
  const object = `${commit}:${file}`;
  try {
    git(root, ["cat-file", "-e", object]);
  } catch {
    return undefined;
  }
  return git(root, ["show", object]);
}

export function grownSinceBase(
  root: string,
  current: Baseline,
  { variable, name, counted, remedy, rowsIn = readCounts }: Ratchet,
): readonly string[] {
  const base = baseCommit(variable, root);
  if (base === undefined) return [];
  const file = `tools/oxlint/vespin/${name}`;
  const before = fileAt(root, base, file);
  if (before === undefined) return [];
  const held = rowsIn(before);
  const surfaces = fileAt(root, base, `tools/oxlint/vespin/${UI_SURFACES_FILE}`);
  const stood = surfaces === undefined ? [] : readUiSurfaces(surfaces);
  const guarded = Object.entries(current).filter(
    ([row]) =>
      held[row] !== undefined ||
      !isUiSurface(row) ||
      stood.some((surface) => row.startsWith(surface)),
  );
  return grownBaselineEntries(Object.fromEntries(guarded), held, counted, remedy).map(
    (problem) => `${file}: ${problem}`,
  );
}

function git(root: string, args: readonly string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });
}
