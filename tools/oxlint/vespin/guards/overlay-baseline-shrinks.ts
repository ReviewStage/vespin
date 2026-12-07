import { execFileSync } from "node:child_process";
import { env } from "node:process";

import { Schema } from "effect";

import { type Baseline, BaselineSchema } from "../shared/baseline.ts";
import { OVERLAY_BASELINE } from "../shared/overlay-guard.ts";
import type { RepositoryGuard } from "./guard.ts";

const BASELINE_PATH = "tools/oxlint/vespin/overlay-baseline.json";

function baseBaseline(root: string): Baseline | undefined {
  const base = env.OVERLAY_BASELINE_BASE;

  if (base === undefined || base === "") return undefined;

  const git = (args: readonly string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });

  try {
    git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`]);
  } catch {
    throw new Error(`OVERLAY_BASELINE_BASE names ${base}, which is no commit this checkout holds`);
  }

  const object = `${base}:${BASELINE_PATH}`;

  try {
    git(["cat-file", "-e", object]);
  } catch {
    return undefined;
  }

  return Schema.decodeUnknownSync(Schema.fromJsonString(BaselineSchema))(git(["show", object]));
}

async function grownProblems(root: string): Promise<readonly string[]> {
  const before = baseBaseline(root);

  if (before === undefined) return [];

  return Object.entries(OVERLAY_BASELINE).flatMap(([file, count]) => {
    const held = before[file] ?? 0;

    return count > held
      ? [
          `${file} is allowed ${count} overlay(s) where the base allowed ${held}; lay it with layOverlay or write through a WriteDeclaration instead`,
        ]
      : [];
  });
}

export const overlayBaselineShrinksGuard: RepositoryGuard = {
  holds: "overlay-baseline.json only shrinks against the commit it builds on",
  problems: grownProblems,
};
