import { Schema as EffectSchema } from "effect";

export const GITHUB_HOST = "github.com";

const GITHUB_HOSTS: ReadonlySet<string> = new Set([GITHUB_HOST, `www.${GITHUB_HOST}`]);

const GITHUB_REPOSITORY_BOUNDS = {
  MAX_OWNER_CHARS: 39,
  MAX_NAME_CHARS: 100,
} as const;

export const GITHUB_REPOSITORY_GRAMMAR = /^[A-Za-z0-9](?:-?[A-Za-z0-9])*\/[A-Za-z0-9_.-]+$/u;

export const GITHUB_REPOSITORY_MAX_CHARS =
  GITHUB_REPOSITORY_BOUNDS.MAX_OWNER_CHARS + 1 + GITHUB_REPOSITORY_BOUNDS.MAX_NAME_CHARS;

const DOT_NAME = /\/\.{1,2}$/u;

export const GITHUB_SSO_URL_PATTERN =
  /^https:\/\/github\.com\/[A-Za-z0-9/_.-]+(?:\?[A-Za-z0-9_.~=&%+-]*)?$/u;

interface GithubRepositoryParts {
  readonly owner: string;
  readonly repo: string;
}

export function isGithubRepositoryName(words: string): boolean {
  if (!GITHUB_REPOSITORY_GRAMMAR.test(words) || DOT_NAME.test(words)) return false;
  const { owner, repo } = repositoryParts(words);

  return (
    owner.length <= GITHUB_REPOSITORY_BOUNDS.MAX_OWNER_CHARS &&
    repo.length <= GITHUB_REPOSITORY_BOUNDS.MAX_NAME_CHARS
  );
}

export const githubRepositoryFullNameSchema = EffectSchema.Trim.check(
  EffectSchema.isMaxLength(GITHUB_REPOSITORY_MAX_CHARS),
  EffectSchema.isPattern(GITHUB_REPOSITORY_GRAMMAR),
  EffectSchema.makeFilter(isGithubRepositoryName),
);

export function isGithubHost(hostname: string): boolean {
  return GITHUB_HOSTS.has(hostname.toLowerCase());
}

export function repositoryParts(fullName: string): GithubRepositoryParts {
  const slash = fullName.indexOf("/");

  if (slash < 0) return { owner: "", repo: fullName };

  return { owner: fullName.slice(0, slash), repo: fullName.slice(slash + 1) };
}

export function sameRepository(one: string | null, other: string | null): boolean {
  return one !== null && other !== null && one.toLowerCase() === other.toLowerCase();
}
