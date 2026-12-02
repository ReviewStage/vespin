export interface GitHubAutolink {
  readonly start: number;
  readonly end: number;
  readonly label: string;
  readonly href: string;
}

const GITHUB = "https://github.com";

const SHORT_HASH = 7;

const AUTOLINK =
  /@([a-zA-Z\d](?:[a-zA-Z\d]|-(?=[a-zA-Z\d])){0,38})(?:\/([a-zA-Z\d](?:[\w-]|\.(?=[\w-])){0,99}))?|(?:([a-zA-Z\d][\w.-]{0,38})\/([\w.-]{1,100}))?#(\d{1,10})|(?:([a-zA-Z\d][\w.-]{0,38})\/([\w.-]{1,100})@)?([\da-f]{40})/gu;

const JOINED_BEFORE = /[\w./@#&+-]/u;

const JOINED_AFTER = /[\w/]/u;

function repositoryOf(
  owner: string | undefined,
  name: string | undefined,
  repository: string | null,
): string | undefined {
  return owner !== undefined && name !== undefined ? `${owner}/${name}` : (repository ?? undefined);
}

function linkOf(match: RegExpExecArray, repository: string | null) {
  const [written, login, team, owner, name, number, hashOwner, hashName, hash] = match;

  if (login !== undefined) {
    return {
      label: written,
      href: team === undefined ? `${GITHUB}/${login}` : `${GITHUB}/orgs/${login}/teams/${team}`,
    };
  }

  if (number !== undefined) {
    const named = repositoryOf(owner, name, repository);

    return named === undefined
      ? undefined
      : { label: written, href: `${GITHUB}/${named}/issues/${number}` };
  }

  const named = repositoryOf(hashOwner, hashName, repository);

  if (hash === undefined || named === undefined) return undefined;
  const short = hash.slice(0, SHORT_HASH);

  return {
    label: hashOwner === undefined ? short : `${named}@${short}`,
    href: `${GITHUB}/${named}/commit/${hash}`,
  };
}

export function githubAutolinks(
  words: string,
  repository: string | null,
): readonly GitHubAutolink[] {
  const found: GitHubAutolink[] = [];

  for (const match of words.matchAll(AUTOLINK)) {
    const start = match.index;
    const end = start + match[0].length;
    const before = words[start - 1] ?? "";
    const after = words[end] ?? "";

    if (JOINED_BEFORE.test(before) || JOINED_AFTER.test(after)) continue;
    const link = linkOf(match, repository);

    if (link !== undefined) found.push({ start, end, ...link });
  }

  return found;
}
