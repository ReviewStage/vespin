import { andList, countWords, TERM } from "./words.js";

export function repositoryOwners(fullNames: readonly string[]): readonly string[] {
  const owners = new Map<string, string>();

  for (const fullName of fullNames) {
    const owner = fullName.slice(0, fullName.indexOf("/"));

    if (!owners.has(owner.toLowerCase())) owners.set(owner.toLowerCase(), owner);
  }

  return [...owners.values()];
}

export function githubHoldsWords(
  logins: readonly string[],
  count: number | undefined,
): string | undefined {
  if (logins.length === 0) return undefined;

  const names = andList(logins);

  return count === undefined ? names : `${names}, ${countWords(count, TERM.REPOSITORY)}`;
}
