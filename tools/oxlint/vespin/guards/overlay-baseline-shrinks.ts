import { Schema } from "effect";

import { type Baseline, BaselineSchema } from "../shared/baseline.ts";
import { OVERLAY_BASELINE } from "../shared/overlay-guard.ts";
import { baseCommit, fileAt } from "./base-file.ts";
import type { RepositoryGuard } from "./guard.ts";

const BASELINE_PATH = "tools/oxlint/vespin/overlay-baseline.json";

function baseBaseline(root: string): Baseline | undefined {
  const base = baseCommit("OVERLAY_BASELINE_BASE", root);
  const before = base === undefined ? undefined : fileAt(root, base, BASELINE_PATH);

  if (before === undefined) return undefined;

  return Schema.decodeUnknownSync(Schema.fromJsonString(BaselineSchema))(before);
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
