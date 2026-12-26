const SHORT_COMMIT_CHARS = 7;

export function shortCommit(sha: string): string {
  return sha.slice(0, SHORT_COMMIT_CHARS);
}

export function fileName(path: string): string {
  return path.split("/").at(-1) ?? path;
}
