import { grownBaselineEntries } from "../shared/baseline.ts";
import { OVERLAY_BASELINE } from "../shared/overlay-guard.ts";
import { baselineAt } from "./base-file.ts";
import type { RepositoryGuard } from "./guard.ts";

async function grownProblems(root: string): Promise<readonly string[]> {
  const before = baselineAt(
    "OVERLAY_BASELINE_BASE",
    root,
    "tools/oxlint/vespin/overlay-baseline.json",
  );

  if (before === undefined) return [];

  return grownBaselineEntries(
    OVERLAY_BASELINE,
    before,
    "overlay(s)",
    "lay it with layOverlay or write through a WriteDeclaration instead",
  );
}

export const overlayBaselineShrinksGuard: RepositoryGuard = {
  holds: "overlay-baseline.json only shrinks against the commit it builds on",
  problems: grownProblems,
};
