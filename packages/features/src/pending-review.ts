import type { PendingReviewComment, ReviewThread } from "./agent-wire.js";

export const PENDING_WORD = "Pending";

function commentOf(draft: PendingReviewComment): ReviewThread["comments"][number] {
  return { by: draft.by, html: draft.html, body: draft.body, at: draft.at, url: draft.id };
}

function threadOf(draft: PendingReviewComment): ReviewThread {
  return {
    path: draft.path,
    line: draft.line,
    startLine: draft.startLine,
    originalLine: draft.line,
    originalStartLine: draft.startLine,
    side: draft.side,
    startSide: draft.startSide,
    diffHunk: "",
    resolved: false,
    outdated: false,
    comments: [commentOf(draft)],
    more: 0,
  };
}

export function withPendingReplies(
  thread: ReviewThread,
  drafts: readonly PendingReviewComment[],
): ReviewThread {
  const own = thread.id === undefined ? [] : drafts.filter((draft) => draft.threadId === thread.id);

  return own.length === 0
    ? thread
    : { ...thread, comments: [...thread.comments, ...own.map(commentOf)] };
}

export function pendingStarts(
  threads: readonly ReviewThread[],
  drafts: readonly PendingReviewComment[],
): readonly ReviewThread[] {
  const known = new Set(threads.flatMap((thread) => (thread.id === undefined ? [] : [thread.id])));

  return drafts.flatMap((draft) =>
    draft.threadId === undefined || !known.has(draft.threadId) ? [threadOf(draft)] : [],
  );
}

export function pendingThreadsOf(
  threads: readonly ReviewThread[],
  drafts: readonly PendingReviewComment[],
): readonly ReviewThread[] {
  if (drafts.length === 0) return threads;

  return [
    ...threads.map((thread) => withPendingReplies(thread, drafts)),
    ...pendingStarts(threads, drafts),
  ];
}
