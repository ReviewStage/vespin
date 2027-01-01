import { OVERLAY_BASELINE } from "../shared/overlay-guard.ts";
import { grownSinceBase } from "./base-file.ts";
import type { RepositoryGuard } from "./guard.ts";

async function grownProblems(root: string): Promise<readonly string[]> {
  return grownSinceBase(root, OVERLAY_BASELINE, {
    variable: "OVERLAY_BASELINE_BASE",
    name: "overlay-baseline.json",
    counted: "overlay(s)",
    remedy: "lay it with layOverlay or write through a WriteDeclaration instead",
  });
}

export const overlayBaselineShrinksGuard: RepositoryGuard = {
  holds: "overlay-baseline.json only shrinks against the commit it builds on",
  problems: grownProblems,
};
