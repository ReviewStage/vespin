import type { AgentSummary } from "./agent-wire.js";
import { COMPOSER_DRAFT_PLACE, type ComposerDraftPlace } from "./composer-draft-wire.js";
import { type DraftPicks, draftHoldsPicks } from "./inbox-draft.js";
import { UNDELIVERED_FILES_LOST, UNDELIVERED_WORDS } from "./inbox-undelivered.js";
import {
  INBOX_STATUS,
  type InboxAnswers,
  type InboxItem,
  type InboxItemHome,
} from "./inbox-wire.js";
import { agentPlace, inboxItemPlace, type LinkDestination, messagePlace } from "./link-grammar.js";
import { chatAskMessage } from "./manager-chat-ask.js";
import { SENT_PLACE, type SentRow } from "./sent-wire.js";
import { UNSENT_SEND_KIND, UNSENT_SEND_STATE, type UnsentSend } from "./unsent-sends.js";
import { countWords, IRREVERSIBLE_WORDS } from "./words.js";
import { isManager } from "./workspace-managers-model.js";

export const DRAFTS_AND_SENT_WORDS = "Drafts & sent";

export const DRAFTS_TAB = {
  DRAFTS: "drafts",
  UNSENT: "unsent",
  SENT: "sent",
} as const;

export type DraftsTab = (typeof DRAFTS_TAB)[keyof typeof DRAFTS_TAB];

export const DRAFTS_TAB_WORDS = {
  [DRAFTS_TAB.DRAFTS]: "Drafts",
  [DRAFTS_TAB.UNSENT]: "Unsent",
  [DRAFTS_TAB.SENT]: "Sent",
} as const satisfies Record<DraftsTab, string>;

export const DRAFTS_SENT_WORDS = {
  TABS: "Drafts and sent messages",
  DRAFTS_LIST: "Drafts",
  UNSENT_LIST: "Unsent messages",
  SENT_LIST: "Sent messages",
  READING_SENT: "Reading your sent messages",
  NO_DRAFTS: "No drafts",
  NO_DRAFTS_LINE: "A message you start and leave unsent waits here.",
  NO_UNSENT: "Nothing unsent",
  NO_UNSENT_LINE: "Messages waiting for a connection or that could not be sent show here.",
  NO_SENT: "Nothing sent yet",
  NO_SENT_LINE: "Your messages to agents and Managers in this workspace show here.",
  SENT_UNREAD: "Couldn't load your sent messages.",
  DRAFT: "Draft",
  DELETE: "Delete draft",
  DELETE_TITLE: "Delete draft?",
  DELETE_BODY: `It will not be sent, and any files it carries go with it. ${IRREVERSIBLE_WORDS}`,
  DELETING: "Deleting",
  SEND: "Send message",
  UNSENT: "The draft could not be sent. It is still here.",
  THREAD: "Thread",
  REPLY: "Reply",
  AGENT: "Agent",
  EDIT: "Edit draft",
  OPEN: "Open",
  OPEN_AGENT: "Open agent",
  COPY: "Copy",
} as const;

const FILE_NOUN = { one: "file", many: "files" } as const;

export interface ListedComposerDraft extends DraftPicks {
  readonly placeKey: string;
  readonly place: ComposerDraftPlace;
  readonly text: string;
  readonly attachmentCount: number;
  readonly revision?: number | undefined;
  readonly updatedAt: number;
}

export function sentDestination(sent: SentRow, manager = false): LinkDestination {
  if (sent.place === SENT_PLACE.ITEM && sent.itemId !== null) {
    if (sent.threadRoot !== null) {
      return messagePlace(sent.agentId, sent.taskId, sent.threadRoot);
    }

    if (manager) return agentPlace(sent.agentId, sent.taskId);

    return inboxItemPlace({ itemId: sent.itemId, taskId: sent.taskId, agentId: sent.agentId });
  }

  const messageId =
    sent.place === SENT_PLACE.TRANSCRIPT ? sent.id : (sent.threadRoot ?? sent.chatId);

  return messageId === null
    ? agentPlace(sent.agentId, sent.taskId)
    : messagePlace(sent.agentId, sent.taskId, messageId);
}

export const INBOX_OPENING = {
  AGENT: "agent",
  CHAT: "chat",
  HOME: "home",
  THREAD: "thread",
} as const;

export type InboxOpening =
  | {
      readonly kind: typeof INBOX_OPENING.CHAT;
      readonly agentId: string;
      readonly message: string;
    }
  | { readonly kind: typeof INBOX_OPENING.AGENT; readonly agentId: string }
  | { readonly kind: typeof INBOX_OPENING.HOME }
  | { readonly kind: typeof INBOX_OPENING.THREAD };

export function inboxOpening(
  item: Pick<InboxItem, "agentId" | "key"> | undefined,
  agent: Pick<AgentSummary, "kind" | "taskId"> | undefined,
  home?: Pick<InboxItemHome, "agentId" | "taskId" | "messageId">,
): InboxOpening {
  if (agent !== undefined && !isManager(agent)) return { kind: INBOX_OPENING.THREAD };
  const message = item === undefined ? undefined : chatAskMessage(item);

  if (item !== undefined && message !== undefined) {
    return { kind: INBOX_OPENING.CHAT, agentId: item.agentId, message };
  }

  if (home === undefined) return { kind: INBOX_OPENING.HOME };

  if (agent === undefined && home.taskId !== null) return { kind: INBOX_OPENING.THREAD };

  return home.messageId === undefined
    ? { kind: INBOX_OPENING.AGENT, agentId: home.agentId }
    : { kind: INBOX_OPENING.CHAT, agentId: home.agentId, message: home.messageId };
}

export function sentPlaceTitle(sent: SentRow): string | undefined {
  if (sent.place === SENT_PLACE.ITEM) return sent.itemTitle ?? DRAFTS_SENT_WORDS.REPLY;

  return sent.threadRoot === null ? undefined : DRAFTS_SENT_WORDS.THREAD;
}

function pickLines({
  choices = [],
  values = [],
  steps = [],
}: Partial<DraftPicks>): readonly string[] {
  return [
    ...choices,
    ...values
      .map(({ label, value }) => `${label}: ${String(value).trim()}`)
      .filter((line) => !line.endsWith(": ")),
    ...(steps.length > 0 ? [`${steps.length} checked`] : []),
  ];
}

function answersPreviewText(answers: InboxAnswers | null | undefined, separator = " · "): string {
  if (answers === undefined || answers === null) return "";

  return pickLines(answers).join(separator);
}

export function sentPreviewText(sent: SentRow): string {
  const trimmed = sent.text.trim();

  if (trimmed !== "") return sent.text;

  const answered = answersPreviewText(sent.answers);

  if (answered !== "") return answered;

  const files = sent.files ?? [];

  if (files.length === 1) return files[0]?.name ?? "";

  if (files.length > 1) return countWords(files.length, FILE_NOUN);

  return "";
}

export function initialDraftsTab(failedCount: number): DraftsTab {
  return failedCount > 0 ? DRAFTS_TAB.UNSENT : DRAFTS_TAB.DRAFTS;
}

export function unsentPlaceTitle(
  send: UnsentSend,
  itemTitle?: string | undefined,
): string | undefined {
  if (send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE) return itemTitle ?? DRAFTS_SENT_WORDS.REPLY;

  return send.threadRoot !== undefined ? DRAFTS_SENT_WORDS.THREAD : undefined;
}

export function unsentPreviewText(send: UnsentSend): string {
  if (send.text.trim() !== "") return send.text;

  if (send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE) {
    const answered = answersPreviewText(send.answers, ", ");

    if (answered !== "") return answered;

    if (send.files > 0) return countWords(send.files, FILE_NOUN);
  }

  return "";
}

export function unsentStatusLine(send: UnsentSend): string | undefined {
  if (send.state === UNSENT_SEND_STATE.QUEUED) return undefined;

  if (send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE && send.filesLost) {
    return UNDELIVERED_FILES_LOST;
  }

  return send.why || UNDELIVERED_WORDS.NOT_DELIVERED;
}

export function unsentCanRetry(send: UnsentSend): boolean {
  return (
    send.state === UNSENT_SEND_STATE.FAILED &&
    !(send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE && send.filesLost)
  );
}

export function unsentAgentId(
  send: UnsentSend,
  itemAgentId?: string | undefined,
): string | undefined {
  return send.kind === UNSENT_SEND_KIND.CHAT_SEND ? send.agentId : itemAgentId;
}

export interface UnsentWorkspaceRows {
  readonly agentIdOf: (send: UnsentSend) => string | undefined;
  readonly agentWorkspaces: ReadonlyMap<string, string | undefined>;
  readonly taskWorkspaces: ReadonlyMap<string, string>;
}

function unsentWorkspaceId(
  send: UnsentSend,
  { agentIdOf, agentWorkspaces, taskWorkspaces }: UnsentWorkspaceRows,
): string | undefined {
  if (send.workspaceId !== undefined) return send.workspaceId;

  const taskWorkspace =
    send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE && send.taskId !== null
      ? taskWorkspaces.get(send.taskId)
      : undefined;

  if (taskWorkspace !== undefined) return taskWorkspace;
  const agentId = agentIdOf(send);

  return agentId === undefined ? undefined : agentWorkspaces.get(agentId);
}

export function workspaceUnsentSends(
  sends: readonly UnsentSend[],
  workspaceId: string | undefined,
  rows: UnsentWorkspaceRows,
): readonly UnsentSend[] {
  if (workspaceId === undefined || sends.length === 0) return sends;

  return sends.filter((send) => {
    const known = unsentWorkspaceId(send, rows);

    return known === undefined || known === workspaceId;
  });
}

export function draftPlaceTitle(
  place: ComposerDraftPlace,
  itemTitle?: string | undefined,
): string | undefined {
  if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) return itemTitle ?? DRAFTS_SENT_WORDS.REPLY;

  return place.thread === undefined ? undefined : DRAFTS_SENT_WORDS.THREAD;
}

export function draftPickSummary(draft: DraftPicks): readonly string[] {
  return [
    ...pickLines(draft),
    ...(draft.press !== undefined && draft.choices.length === 0 ? [draft.press] : []),
  ];
}

export function draftHasContent(
  draft: Pick<
    ListedComposerDraft,
    "text" | "attachmentCount" | "choices" | "values" | "steps" | "press"
  >,
): boolean {
  return draft.text.trim() !== "" || draft.attachmentCount > 0 || draftHoldsPicks(draft);
}

export function sortComposerDrafts<
  Draft extends { readonly updatedAt: number; readonly placeKey: string },
>(drafts: readonly Draft[]): readonly Draft[] {
  return drafts.toSorted((one, other) => {
    if (other.updatedAt !== one.updatedAt) return other.updatedAt - one.updatedAt;

    return one.placeKey < other.placeKey ? -1 : one.placeKey > other.placeKey ? 1 : 0;
  });
}

type InboxDraftPlace = Extract<
  ComposerDraftPlace,
  { readonly kind: typeof COMPOSER_DRAFT_PLACE.INBOX }
>;

type AgentDraftPlace = Extract<
  ComposerDraftPlace,
  { readonly kind: typeof COMPOSER_DRAFT_PLACE.AGENT }
>;

type AskStanding = Pick<InboxItem, "revision" | "status">;

function draftWithoutLapsedPicks(
  draft: ListedComposerDraft,
  askOf: (place: ListedComposerDraft["place"]) => AskStanding | undefined,
): ListedComposerDraft {
  if (!draftHoldsPicks(draft)) return draft;

  const item = askOf(draft.place);

  const standing =
    item !== undefined && item.status === INBOX_STATUS.OPEN && draft.revision === item.revision;

  if (standing) return draft;

  return {
    placeKey: draft.placeKey,
    place: draft.place,
    text: draft.text,
    attachmentCount: draft.attachmentCount,
    choices: [],
    values: [],
    updatedAt: draft.updatedAt,
  };
}

export function workspaceDrafts(input: {
  readonly drafts: readonly ListedComposerDraft[];
  readonly agentIds: ReadonlySet<string>;
  readonly inboxItemOf: (place: InboxDraftPlace) => AskStanding | undefined;
  readonly threadAskOf: (place: AgentDraftPlace) => AskStanding | undefined;
}): readonly ListedComposerDraft[] {
  const kept = input.drafts
    .map((draft) =>
      draftWithoutLapsedPicks(draft, (place) =>
        place.kind === COMPOSER_DRAFT_PLACE.INBOX
          ? input.inboxItemOf(place)
          : input.threadAskOf(place),
      ),
    )
    .filter((draft) => draftHasContent(draft) && input.agentIds.has(draft.place.agentId));

  return sortComposerDrafts(kept);
}
