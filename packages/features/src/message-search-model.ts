import type { InboxLineKind } from "./inbox-list-model.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";
import type { ManagerFace } from "./manager-face.js";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  type MessageSearchHit,
  type MessageSearchKind,
} from "./message-search-live.js";
import type { MatchRange } from "./search-tokens.js";
import type { TaskStatus } from "./task-wire.js";
import { taskKey } from "./workspace-key.js";

export const MESSAGE_HIT_OPENING = {
  CHAT: "chat",
  THREAD: "thread",
  INBOX: "inbox",
  TASK: "task",
} as const;

export type MessageHitOpening =
  | {
      readonly kind: typeof MESSAGE_HIT_OPENING.CHAT;
      readonly agentId: string;
      readonly messageId: string;
    }
  | {
      readonly kind: typeof MESSAGE_HIT_OPENING.THREAD;
      readonly agentId: string;
      readonly threadRoot: string;
      readonly messageId: string;
    }
  | {
      readonly kind: typeof MESSAGE_HIT_OPENING.INBOX;
      readonly itemId: string;
      readonly taskId: string | undefined;
      readonly messageId: string | undefined;
    }
  | { readonly kind: typeof MESSAGE_HIT_OPENING.TASK; readonly taskId: string };

export function messageHitOpening(hit: MessageSearchHit): MessageHitOpening | undefined {
  switch (hit.kind) {
    case MESSAGE_SEARCH_KIND.MANAGER_CHAT:
      return hit.agentId === null || hit.chatId === null
        ? undefined
        : { kind: MESSAGE_HIT_OPENING.CHAT, agentId: hit.agentId, messageId: hit.chatId };

    case MESSAGE_SEARCH_KIND.MANAGER_THREAD:
      return hit.agentId === null || hit.threadRoot === null
        ? undefined
        : {
            kind: MESSAGE_HIT_OPENING.THREAD,
            agentId: hit.agentId,
            threadRoot: hit.threadRoot,
            messageId: hit.chatId ?? hit.threadRoot,
          };

    case MESSAGE_SEARCH_KIND.INBOX_THREAD:
      return hit.itemId === null
        ? undefined
        : {
            kind: MESSAGE_HIT_OPENING.INBOX,
            itemId: hit.itemId,
            taskId: hit.taskId ?? undefined,
            messageId: hit.field === MESSAGE_SEARCH_FIELD.MESSAGE ? hit.id : undefined,
          };

    case MESSAGE_SEARCH_KIND.TASK:
      return hit.taskId === null
        ? undefined
        : { kind: MESSAGE_HIT_OPENING.TASK, taskId: hit.taskId };

    case null:
      return undefined;
  }
}

export const MESSAGE_HIT_ICON = {
  MANAGER_OR_AGENT: "managerOrAgent",
  TASK: "task",
  INBOX: "inbox",
  GENERIC: "generic",
} as const;

export type MessageHitIcon =
  | {
      readonly kind: typeof MESSAGE_HIT_ICON.MANAGER_OR_AGENT;
      readonly agentId: string;
      readonly model: string | undefined;
      readonly face: ManagerFace | undefined;
    }
  | {
      readonly kind: typeof MESSAGE_HIT_ICON.TASK;
      readonly taskId: string;
      readonly status: TaskStatus | undefined;
    }
  | {
      readonly kind: typeof MESSAGE_HIT_ICON.INBOX;
      readonly itemId: string;
      readonly line: InboxLineKind | undefined;
    }
  | { readonly kind: typeof MESSAGE_HIT_ICON.GENERIC };

const GENERIC_ICON: MessageHitIcon = { kind: MESSAGE_HIT_ICON.GENERIC };

export function messageHitIcon(hit: MessageSearchHit): MessageHitIcon {
  switch (hit.kind) {
    case MESSAGE_SEARCH_KIND.MANAGER_CHAT:
    case MESSAGE_SEARCH_KIND.MANAGER_THREAD:
      return hit.agentId === null
        ? GENERIC_ICON
        : {
            kind: MESSAGE_HIT_ICON.MANAGER_OR_AGENT,
            agentId: hit.agentId,
            model: hit.agentModel ?? undefined,
            face: hit.agentFace ?? undefined,
          };

    case MESSAGE_SEARCH_KIND.INBOX_THREAD:
      return hit.itemId === null
        ? GENERIC_ICON
        : { kind: MESSAGE_HIT_ICON.INBOX, itemId: hit.itemId, line: hit.itemKind ?? undefined };

    case MESSAGE_SEARCH_KIND.TASK:
      return hit.taskId === null
        ? GENERIC_ICON
        : { kind: MESSAGE_HIT_ICON.TASK, taskId: hit.taskId, status: hit.taskStatus ?? undefined };

    case null:
      return GENERIC_ICON;
  }
}

export const MESSAGE_HIT_AUTHOR = {
  PERSON: "person",
  AGENT: "agent",
} as const;

export type MessageHitAuthor =
  | {
      readonly kind: typeof MESSAGE_HIT_AUTHOR.PERSON;
      readonly userId: string | undefined;
      readonly name: string | undefined;
    }
  | {
      readonly kind: typeof MESSAGE_HIT_AUTHOR.AGENT;
      readonly agentId: string;
      readonly model: string | undefined;
      readonly face: ManagerFace | undefined;
    };

export function messageHitAuthor(hit: MessageSearchHit): MessageHitAuthor | undefined {
  switch (hit.authorKind) {
    case MANAGER_CHAT_AUTHOR.PERSON:
      return hit.authorUserId === null && hit.authorName === null
        ? undefined
        : {
            kind: MESSAGE_HIT_AUTHOR.PERSON,
            userId: hit.authorUserId ?? undefined,
            name: hit.authorName ?? undefined,
          };

    case MANAGER_CHAT_AUTHOR.AGENT:
      return hit.agentId === null
        ? undefined
        : {
            kind: MESSAGE_HIT_AUTHOR.AGENT,
            agentId: hit.agentId,
            model: hit.agentModel ?? undefined,
            face: hit.agentFace ?? undefined,
          };

    case null:
      return undefined;
  }
}

export interface OpenedMessageHit {
  readonly hit: MessageSearchHit;
  readonly opening: MessageHitOpening;
}

export function searchHitsShown(
  served: readonly MessageSearchHit[] | undefined,
  current: boolean,
  kept: readonly MessageSearchHit[] | undefined,
): readonly MessageSearchHit[] | undefined {
  return (served !== undefined && current) || kept === undefined || kept.length === 0
    ? served
    : kept;
}

export interface MessageHitPlace {
  readonly placeId: string;
  readonly kind: MessageSearchKind;
  readonly hits: readonly OpenedMessageHit[];
}

export function openedMessageHits(hits: readonly MessageSearchHit[]): readonly OpenedMessageHit[] {
  return hits.flatMap((hit) => {
    const opening = messageHitOpening(hit);

    return opening === undefined ? [] : [{ hit, opening }];
  });
}

export function messageHitPlaces(hits: readonly OpenedMessageHit[]): readonly MessageHitPlace[] {
  const places: { placeId: string; kind: MessageSearchKind; hits: OpenedMessageHit[] }[] = [];

  for (const opened of hits) {
    const last = places.at(-1);

    if (last?.placeId === opened.hit.placeId) {
      last.hits.push(opened);

      continue;
    }

    places.push({
      placeId: opened.hit.placeId,
      kind: opened.hit.kind ?? MESSAGE_SEARCH_KIND.MANAGER_CHAT,
      hits: [opened],
    });
  }

  return places;
}

export const MESSAGE_HIT_WORDS = {
  MESSAGES: "Messages",
  TITLE: "Title",
  DESCRIPTION: "Description",
  READING: "Searching messages…",
  FAILED: "Messages could not be searched.",
} as const;

export function messageHitPlaceName(
  hit: MessageSearchHit,
  workspaceName: string | undefined,
): string {
  if (
    hit.kind !== MESSAGE_SEARCH_KIND.TASK ||
    hit.taskNumber === null ||
    workspaceName === undefined
  ) {
    return hit.placeName;
  }

  return `${taskKey(workspaceName, hit.taskNumber)} ${hit.placeName}`;
}

function fieldWord(hit: MessageSearchHit): string | undefined {
  if (hit.field === MESSAGE_SEARCH_FIELD.TITLE) return MESSAGE_HIT_WORDS.TITLE;

  return hit.field === MESSAGE_SEARCH_FIELD.DESCRIPTION ? MESSAGE_HIT_WORDS.DESCRIPTION : undefined;
}

export function messageHitWho(hit: MessageSearchHit): string {
  return hit.authorName ?? fieldWord(hit) ?? hit.placeName;
}

export function messageHitWhere(
  hit: MessageSearchHit,
  workspaceName: string | undefined,
): string | undefined {
  if (hit.kind === MESSAGE_SEARCH_KIND.TASK && hit.field === MESSAGE_SEARCH_FIELD.TITLE) {
    return hit.taskNumber === null || workspaceName === undefined
      ? undefined
      : taskKey(workspaceName, hit.taskNumber);
  }

  return hit.placeName === messageHitWho(hit) ? undefined : messageHitPlaceName(hit, workspaceName);
}

const SNIPPET_LEAD_CHARS = 40;

const SNIPPET_CUT = "… ";

export interface ShownSnippet {
  readonly snippet: string;
  readonly marks: readonly MatchRange[];
}

export function messageHitSnippet(hit: MessageSearchHit): ShownSnippet {
  const { snippet } = hit;
  const marks = messageHitMarks(hit);
  const first = marks[0]?.start ?? 0;

  if (first <= SNIPPET_LEAD_CHARS) return { snippet, marks };

  const space = snippet.indexOf(" ", first - SNIPPET_LEAD_CHARS);
  const from = space === -1 || space >= first ? first : space + 1;
  const moved = SNIPPET_CUT.length - from;

  return {
    snippet: `${SNIPPET_CUT}${snippet.slice(from)}`,
    marks: marks.map(({ start, end }) => ({ start: start + moved, end: end + moved })),
  };
}

export function messageHitMarks(hit: MessageSearchHit): readonly MatchRange[] {
  const length = hit.snippet.length;
  let reached = 0;

  return hit.marks
    .toSorted((first, second) => first[0] - second[0])
    .flatMap(([start, end]) => {
      const from = Math.max(start, reached, 0);
      const to = Math.min(end, length);

      if (to <= from) return [];
      reached = to;

      return [{ start: from, end: to }];
    });
}
