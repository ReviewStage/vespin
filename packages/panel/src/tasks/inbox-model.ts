import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import type { AgentSummary } from "@repo/features/agent-wire";
import type { FileChip } from "@repo/features/attachment-model";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { waitsOnReaderNow } from "@repo/features/inbox-list-model";
import { INBOX_STATUS, type InboxItem, type InboxMessage } from "@repo/features/inbox-wire";
import { UNHEARD_OFFLINE } from "./agent-model.js";

export interface InboxNote {
  readonly words: string;
  readonly failure?: AgentCallFailure | undefined;
}

export function inboxNoteWords(
  note: InboxNote,
  agent: AgentSummary | undefined,
  connected: boolean,
): string | undefined {
  if (note.failure === AGENT_CALL_FAILURE.NOT_FOUND && agent?.archivedAt !== undefined) {
    return undefined;
  }

  const offline = !connected && note.failure === AGENT_CALL_FAILURE.UNANSWERED;

  return offline ? UNHEARD_OFFLINE.ALONE : note.words;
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
    mediaId: file.attachmentId,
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
