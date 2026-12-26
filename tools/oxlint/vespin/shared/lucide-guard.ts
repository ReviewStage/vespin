import { type Baseline, readBaseline } from "./baseline.ts";

const DOOR_DIRECTORY = "packages/ui/src/icons/";

export function isLucideModule(specifier: unknown): boolean {
  return typeof specifier === "string" && /^lucide-react(?:\/|$)/u.test(specifier);
}

export function isDoorFile(repositoryPath: string): boolean {
  return repositoryPath.startsWith(DOOR_DIRECTORY);
}

export const LUCIDE_BASELINE: Baseline = readBaseline("lucide-baseline.json");
