export interface NamedLines {
  readonly path: string;
  readonly startLine?: number | undefined;
  readonly endLine?: number | undefined;
}

const SHORT_COMMIT_CHARS = 7;

export function lineRangeText(ref: Omit<NamedLines, "path">): string | undefined {
  if (ref.startLine === undefined || ref.endLine === undefined) return undefined;

  return ref.startLine === ref.endLine
    ? `Line ${ref.startLine}`
    : `Lines ${ref.startLine}–${ref.endLine}`;
}

export function fileRefText(ref: NamedLines): string {
  const lines = lineRangeText(ref);

  return lines === undefined ? ref.path : `${ref.path}, ${lines}`;
}

export function shortCommit(sha: string): string {
  return sha.slice(0, SHORT_COMMIT_CHARS);
}

export function fileName(path: string): string {
  return path.split("/").at(-1) ?? path;
}
