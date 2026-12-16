export const ARRAY_IS_ARRAY_GUARD_RULE = "vespin/no-array-is-array";

const UNLINTED_ROOTS = [
  ".agents/",
  "packages/agent-runner/src/codex-protocol/",
  "tools/oxlint/",
] as const;

export function isArrayIsArrayWatched(relativePath: string): boolean {
  return !UNLINTED_ROOTS.some((root) => relativePath.startsWith(root));
}
