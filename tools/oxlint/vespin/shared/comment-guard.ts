import { isExcludedPath } from "@repo/strip-comments/rules";

export const COMMENT_GUARD_RULE = "vespin/no-comments";

export const COMMENT_SOURCE = /\.[cm]?[jt]sx?$/u;

const UNLINTED_COMMENT_ROOTS = [".agents/", "tools/oxlint/vespin/"] as const;

export function isCommentWatched(file: string): boolean {
  return !isExcludedPath(file) && !UNLINTED_COMMENT_ROOTS.some((root) => file.startsWith(root));
}
