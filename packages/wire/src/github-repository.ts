/**
 * github-repository.ts -- GitHub's rules for a repository: its `owner/name`, its parts, when two name one, and GitHub's own hosts.
 *
 * Every side that reads a repository's name or a GitHub address reads it
 * here, so a name one side takes is a name every side takes.
 */

/** GitHub's own web host. */
export const GITHUB_HOST = "github.com";

/** The hosts GitHub's pages stand on: its own, and the `www.` it answers on too. */
const GITHUB_HOSTS: ReadonlySet<string> = new Set([GITHUB_HOST, `www.${GITHUB_HOST}`]);

/** How long GitHub lets an account's and a repository's name be. */
const GITHUB_REPOSITORY_BOUNDS = {
  MAX_OWNER_CHARS: 39,
  MAX_NAME_CHARS: 100,
} as const;

/**
 * A repository's full name, `owner/name`, as GitHub allows it: an account's
 * name of letters, digits, and single hyphens between them, and a
 * repository's of letters, digits, `_`, `.`, and `-`, but for a name of `.`
 * or `..`, which `isGithubRepositoryName` refuses beside it. Note that it
 * holds no lookaround, because a tool's input schema carries it to every
 * harness, and Gemini's (agy) checks each pattern as RE2, which has none,
 * refusing every tool of the turn over one such pattern.
 */
export const GITHUB_REPOSITORY_GRAMMAR = /^[A-Za-z0-9](?:-?[A-Za-z0-9])*\/[A-Za-z0-9_.-]+$/u;

/** The longest `owner/name` GitHub allows. */
export const GITHUB_REPOSITORY_MAX_CHARS =
  GITHUB_REPOSITORY_BOUNDS.MAX_OWNER_CHARS + 1 + GITHUB_REPOSITORY_BOUNDS.MAX_NAME_CHARS;

const DOT_NAME = /\/\.{1,2}$/u;

/** Where GitHub's SAML SSO authorization may live: a page of GitHub's own site, with the query GitHub gives it. */
export const GITHUB_SSO_URL_PATTERN =
  /^https:\/\/github\.com\/[A-Za-z0-9/_.-]+(?:\?[A-Za-z0-9_.~=&%+-]*)?$/u;

/** A repository as GitHub's routes name it: its owner and its name. */
interface GithubRepositoryParts {
  readonly owner: string;
  readonly repo: string;
}

/** Whether the words name a GitHub repository as `owner/name`, each part within GitHub's bounds. */
export function isGithubRepositoryName(words: string): boolean {
  if (!GITHUB_REPOSITORY_GRAMMAR.test(words) || DOT_NAME.test(words)) return false;
  const { owner, repo } = repositoryParts(words);

  return (
    owner.length <= GITHUB_REPOSITORY_BOUNDS.MAX_OWNER_CHARS &&
    repo.length <= GITHUB_REPOSITORY_BOUNDS.MAX_NAME_CHARS
  );
}

/** Whether a URL's host is GitHub's own. */
export function isGithubHost(hostname: string): boolean {
  return GITHUB_HOSTS.has(hostname.toLowerCase());
}

/**
 * A repository's owner and name, split at the first slash: everything
 * after it is the name, so a malformed `a/b/c` names no repository `a/b`.
 * A name with no owner is its name alone, its owner empty.
 */
export function repositoryParts(fullName: string): GithubRepositoryParts {
  const slash = fullName.indexOf("/");

  if (slash < 0) return { owner: "", repo: fullName };

  return { owner: fullName.slice(0, slash), repo: fullName.slice(slash + 1) };
}

/** Whether two repositories are one, as GitHub names them whatever their case; no repository is never the same as another. */
export function sameRepository(one: string | null, other: string | null): boolean {
  return one !== null && other !== null && one.toLowerCase() === other.toLowerCase();
}
