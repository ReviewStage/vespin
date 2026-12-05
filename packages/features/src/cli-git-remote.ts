import { isGithubHost, isGithubRepositoryName } from "@repo/wire";

const SCP_REMOTE = /^(?:[^@/:]+@)?([^/:]+):(.+)$/u;

const PATH_SEPARATOR = "/";

const REMOTE_SCHEMES: ReadonlySet<string> = new Set(["ssh:", "https:", "http:", "git:"]);

function repositoryOfPath(path: string): string | undefined {
  let start = 0;
  let end = path.length;

  while (start < end && path[start] === PATH_SEPARATOR) start += 1;

  while (end > start && path[end - 1] === PATH_SEPARATOR) end -= 1;
  const named = path.slice(start, end).replace(/\.git$/u, "");

  return isGithubRepositoryName(named) ? named : undefined;
}

export function githubRepositoryOfRemote(remote: string): string | undefined {
  const trimmed = remote.trim();
  const address = URL.canParse(trimmed) ? new URL(trimmed) : undefined;

  if (address !== undefined && REMOTE_SCHEMES.has(address.protocol)) {
    return isGithubHost(address.hostname) ? repositoryOfPath(address.pathname) : undefined;
  }

  const scp = SCP_REMOTE.exec(trimmed);

  if (scp === null) return undefined;
  const [, host = "", path = ""] = scp;

  return isGithubHost(host) ? repositoryOfPath(path) : undefined;
}
