import { AGY_PIN } from "@repo/agent-runner/pins";

export const AGY_PROBE = 'found=$(command -v agy) && printf "%s\\n" "$found" && "$found" --version';

function versionParts(version: string): readonly number[] {
  return version.split(".").map(Number);
}

function atLeast(version: string, floor: string): boolean {
  const have = versionParts(version);
  const need = versionParts(floor);

  if (have.length !== need.length || have.some(Number.isNaN)) return false;
  const differs = have.findIndex((part, index) => part !== need[index]);

  return differs === -1 || (have[differs] ?? 0) > (need[differs] ?? 0);
}

export function agyFromProbe(printed: string): string | undefined {
  const [path, version] = printed
    .trim()
    .split("\n")
    .map((line) => line.trim());

  if (path === undefined || !path.startsWith("/") || version === undefined) return undefined;

  return atLeast(version, AGY_PIN.VERSION) ? path : undefined;
}
