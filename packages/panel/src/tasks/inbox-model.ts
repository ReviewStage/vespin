import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import type { AgentSummary } from "@repo/features/agent-wire";
import type { FileChip } from "@repo/features/attachment-model";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { waitsOnReaderNow } from "@repo/features/inbox-list-model";
import {
  codeLinesReadable,
  INBOX_STATUS,
  type InboxCodeBlock,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { TASK_FILE_BOUNDS } from "@repo/features/task-wire";
import type { RepositoryFileAnswer } from "@repo/features/tasks-view";
import type { AppInboxWaitingItem } from "@repo/host/app-state";
import { HELD_STANDING, type HeldRead } from "@repo/host/held-read";
import { ARCHIVED_AGENT_WORDS, UNHEARD_OFFLINE } from "./agent-model.js";
import type { SnippetLines } from "./code-snippet-model.js";
import { refusalLine, refusalPasses } from "./file-tab-model.js";

export interface InboxNote {
  readonly words: string;
  readonly failure?: AgentCallFailure | undefined;
}

export interface InboxNoteReading {
  readonly words: string;
  readonly unarchive: boolean;
}

export function inboxNoteReading(
  note: InboxNote,
  agent: AgentSummary | undefined,
  connected: boolean,
): InboxNoteReading {
  const archived = note.failure === AGENT_CALL_FAILURE.NOT_FOUND && agent?.archivedAt !== undefined;

  if (archived) return { words: ARCHIVED_AGENT_WORDS.NOTE, unarchive: true };
  const offline = !connected && note.failure === AGENT_CALL_FAILURE.UNANSWERED;

  return { words: offline ? UNHEARD_OFFLINE.ALONE : note.words, unarchive: false };
}

type InboxFile = NonNullable<InboxMessage["files"]>[number];

export function inboxFileChips(
  files: readonly InboxFile[],
  urls: ReadonlyMap<string, string>,
): FileChip[] {
  return files.map((file) => ({
    name: file.name,
    mediaType: file.mediaType,
    url: urls.get(file.attachmentId) ?? "",
  }));
}

export interface InboxBoardView {
  readonly open: readonly InboxItem[];
  readonly waiting: readonly InboxItem[];
  readonly settled: readonly InboxItem[];
}

export function inboxBoard(
  items: readonly InboxItem[],
  readerId: string | undefined,
  now: number,
): InboxBoardView {
  const open = items
    .filter((item) => item.status === INBOX_STATUS.OPEN)
    .toSorted((a, b) => a.postedAt - b.postedAt);

  return {
    open,
    waiting: open.filter((item) => waitsOnReaderNow(inboxRowOf(item), readerId, now)),
    settled: items
      .filter((item) => item.status !== INBOX_STATUS.OPEN)
      .toSorted((a, b) => b.updatedAt - a.updatedAt),
  };
}

export function keyedItem(
  board: InboxBoardView,
  key: string,
  agentId: string | undefined,
): InboxItem | undefined {
  return [...board.open, ...board.settled]
    .filter((item) => item.key === key && (agentId === undefined || item.agentId === agentId))
    .reduce<InboxItem | undefined>(
      (latest, item) => (latest === undefined || item.postedAt > latest.postedAt ? item : latest),
      undefined,
    );
}

export function holdsAsk(item: Pick<AppInboxWaitingItem, "asking">): boolean {
  return item.asking !== false;
}

const CODE_CONTEXT_LINES = 3;

export const CODE_READ = {
  READING: "reading",
  READY: "ready",
  NOTICE: "notice",
} as const;

export type CodeRead =
  | { readonly kind: typeof CODE_READ.READING }
  | { readonly kind: typeof CODE_READ.READY; readonly code: SnippetLines }
  | {
      readonly kind: typeof CODE_READ.NOTICE;
      readonly line: string;
      readonly again: boolean;
    };

const CODE_UNREAD = "These lines could not be read.";

export const CODE_READ_FAILED: CodeRead = {
  kind: CODE_READ.NOTICE,
  line: CODE_UNREAD,
  again: true,
};

export function codeNotice(block: InboxCodeBlock, repository: string | null): string | undefined {
  if (repository === null || repository.toLowerCase() !== block.repo.toLowerCase()) {
    return `These lines are in ${block.repo}, which this task no longer reads.`;
  }

  if (!codeLinesReadable(block)) return "These lines cannot be read.";

  return undefined;
}

export function codeReadOf(block: InboxCodeBlock, held: HeldRead<RepositoryFileAnswer>): CodeRead {
  if (held.standing === HELD_STANDING.NEVER) return { kind: CODE_READ.READING };

  if (held.standing === HELD_STANDING.NEVER_FAILED) return CODE_READ_FAILED;
  const answer = held.value;

  if ("refusal" in answer) {
    return {
      kind: CODE_READ.NOTICE,
      line: refusalLine(answer.refusal, answer.branch, block.sha),
      again: refusalPasses(answer.refusal),
    };
  }

  const firstLine = Math.max(1, block.startLine - CODE_CONTEXT_LINES);

  const lines = answer.text.text
    .split(/\r?\n/u)
    .slice(firstLine - 1, block.endLine + CODE_CONTEXT_LINES)
    .map((line) => line.slice(0, TASK_FILE_BOUNDS.MAX_LINE_CHARS));

  if (firstLine + lines.length <= block.endLine) {
    return {
      kind: CODE_READ.NOTICE,
      line: "The file ends before these lines do at this commit.",
      again: false,
    };
  }

  return {
    kind: CODE_READ.READY,
    code: {
      ref: { path: block.path, startLine: block.startLine, endLine: block.endLine },
      firstLine,
      lines,
    },
  };
}
