import {
  COMPOSER_DRAFT_PLACE,
  type ComposerDraftPlace,
  type ComposerDraftRow,
  composerDraftPlaceKey,
} from "./composer-draft-wire.js";
import { UNDELIVERED_FILES_LOST, UNDELIVERED_WORDS } from "./inbox-undelivered.js";
import {
  INBOX_STATUS,
  type InboxAnswers,
  type InboxFormValue,
  type InboxItem,
  type InboxReplyKind,
} from "./inbox-wire.js";
import { LINK_DESTINATION, type LinkDestination } from "./link-grammar.js";
import { SENT_PLACE, type SentRow } from "./sent-wire.js";
import { UNSENT_SEND_KIND, UNSENT_SEND_STATE, type UnsentSend } from "./unsent-sends.js";
import { countWords, IRREVERSIBLE_WORDS } from "./words.js";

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
  UNSENT_WAITING: "Waiting to send",
  UNSENT_FAILED: "Failed to send",
  READING_SENT: "Reading your sent messages",
  NO_DRAFTS: "No drafts",
  NO_DRAFTS_LINE: "A message you start and leave unsent waits here.",
  NO_UNSENT: "Nothing unsent",
  NO_UNSENT_LINE: "Messages waiting for a connection or that could not be sent show here.",
  NO_SENT: "Nothing sent yet",
  NO_SENT_LINE: "Your messages to agents and Managers in this workspace show here.",
  SENT_UNREAD: "Your sent messages could not be read.",
  DRAFT: "Draft",
  WAITING_FOR_CONNECTION: "Waiting for connection",
  RETRY: "Retry",
  DISCARD: "Discard",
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

export interface DraftPicksInput {
  readonly choices: readonly string[];
  readonly values: readonly InboxFormValue[];
  readonly steps?: readonly number[] | undefined;
  readonly press?: InboxReplyKind | undefined;
}

export interface ListedComposerDraft extends DraftPicksInput {
  readonly placeKey: string;
  readonly place: ComposerDraftPlace;
  readonly text: string;
  readonly attachmentCount: number;
  readonly revision?: number | undefined;
  readonly updatedAt: number;
}

function agentPlace(agentId: string, taskId: string | null): LinkDestination {
  return taskId === null
    ? { kind: LINK_DESTINATION.AGENT, agentId }
    : { kind: LINK_DESTINATION.AGENT, taskId, agentId };
}

function messagePlace(agentId: string, taskId: string | null, messageId: string): LinkDestination {
  return taskId === null
    ? { kind: LINK_DESTINATION.MESSAGE, agentId, messageId }
    : { kind: LINK_DESTINATION.MESSAGE, taskId, agentId, messageId };
}

function itemPlace(agentId: string, taskId: string | null, itemId: string): LinkDestination {
  return taskId === null
    ? { kind: LINK_DESTINATION.INBOX_ITEM, agentId, itemId }
    : { kind: LINK_DESTINATION.INBOX_ITEM, taskId, itemId };
}

export function sentDestination(sent: SentRow, inboxOn: boolean, manager = false): LinkDestination {
  if (sent.place === SENT_PLACE.ITEM && sent.itemId !== null) {
    if (sent.threadRoot !== null) {
      return messagePlace(sent.agentId, sent.taskId, sent.threadRoot);
    }

    if (manager) return agentPlace(sent.agentId, sent.taskId);

    return inboxOn
      ? itemPlace(sent.agentId, sent.taskId, sent.itemId)
      : agentPlace(sent.agentId, sent.taskId);
  }

  const messageId =
    sent.place === SENT_PLACE.TRANSCRIPT ? sent.id : (sent.threadRoot ?? sent.chatId);

  return messageId === null
    ? agentPlace(sent.agentId, sent.taskId)
    : messagePlace(sent.agentId, sent.taskId, messageId);
}

export function sentPlaceTitle(sent: SentRow): string | undefined {
  if (sent.place === SENT_PLACE.ITEM) return sent.itemTitle ?? DRAFTS_SENT_WORDS.REPLY;

  return sent.threadRoot === null ? undefined : DRAFTS_SENT_WORDS.THREAD;
}

function answersPreviewText(answers: InboxAnswers | null | undefined): string {
  if (answers === undefined || answers === null) return "";

  const parts = [
    ...(answers.choices ?? []),
    ...(answers.values ?? [])
      .map(({ label, value }) => `${label}: ${String(value).trim()}`)
      .filter((line) => !line.endsWith(": ")),
    ...((answers.steps?.length ?? 0) > 0 ? [`${answers.steps?.length} checked`] : []),
  ];

  return parts.join(" · ");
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
    const answered = answersPreviewText(send.answers);

    if (answered !== "") return answered;

    if (send.files > 0) return countWords(send.files, FILE_NOUN);
  }

  return "";
}

export function unsentStatusLine(send: UnsentSend): string {
  if (send.state === UNSENT_SEND_STATE.QUEUED) return DRAFTS_SENT_WORDS.WAITING_FOR_CONNECTION;

  if (send.kind === UNSENT_SEND_KIND.INBOX_MESSAGE && send.filesLost) {
    return UNDELIVERED_FILES_LOST;
  }

  return send.why ?? UNDELIVERED_WORDS.NOT_DELIVERED;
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

export function workspaceUnsentSends(
  sends: readonly UnsentSend[],
  workspaceId: string | undefined,
  workspaceOf: (send: UnsentSend) => string | undefined,
): readonly UnsentSend[] {
  if (workspaceId === undefined || sends.length === 0) return sends;

  return sends.filter((send) => {
    const known = workspaceOf(send);

    return known === undefined || known === workspaceId;
  });
}

export function draftPlaceTitle(
  place: ComposerDraftPlace,
  itemTitle?: string | undefined,
  managerChatThread?: boolean,
): string | undefined {
  if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) return itemTitle ?? DRAFTS_SENT_WORDS.REPLY;

  return place.thread !== undefined || managerChatThread === true
    ? DRAFTS_SENT_WORDS.THREAD
    : undefined;
}

function draftHasPicks(draft: DraftPicksInput): boolean {
  return (
    draft.choices.length > 0 ||
    draft.values.some(({ value }) => String(value).trim() !== "") ||
    (draft.steps?.length ?? 0) > 0 ||
    draft.press !== undefined
  );
}

export function draftPickSummary(draft: DraftPicksInput): readonly string[] {
  return [
    ...draft.choices,
    ...draft.values
      .map(({ label, value }) => `${label}: ${String(value).trim()}`)
      .filter((line) => !line.endsWith(": ")),
    ...((draft.steps?.length ?? 0) > 0 ? [`${draft.steps?.length} checked`] : []),
    ...(draft.press !== undefined && draft.choices.length === 0 ? [draft.press] : []),
  ];
}

export function draftHasContent(
  draft: Pick<
    ListedComposerDraft,
    "text" | "attachmentCount" | "choices" | "values" | "steps" | "press"
  >,
): boolean {
  return draft.text.trim() !== "" || draft.attachmentCount > 0 || draftHasPicks(draft);
}

export function sortComposerDrafts<
  Draft extends { readonly updatedAt: number; readonly placeKey: string },
>(drafts: readonly Draft[]): readonly Draft[] {
  return drafts.toSorted((one, other) => {
    if (other.updatedAt !== one.updatedAt) return other.updatedAt - one.updatedAt;

    return one.placeKey < other.placeKey ? -1 : one.placeKey > other.placeKey ? 1 : 0;
  });
}

function cloudRowToDraft(row: ComposerDraftRow): ListedComposerDraft | undefined {
  if (
    row.place.kind !== COMPOSER_DRAFT_PLACE.AGENT &&
    row.place.kind !== COMPOSER_DRAFT_PLACE.INBOX
  ) {
    return undefined;
  }

  return {
    placeKey: composerDraftPlaceKey(row.place),
    place: row.place,
    text: row.text,
    attachmentCount: 0,
    choices: row.choices ?? [],
    values: row.values ?? [],
    ...(row.steps === null ? undefined : { steps: row.steps }),
    ...(row.press === null ? undefined : { press: row.press }),
    ...(row.revision === null ? undefined : { revision: row.revision }),
    updatedAt: row.updatedAt,
  };
}

type InboxDraftPlace = Extract<
  ComposerDraftPlace,
  { readonly kind: typeof COMPOSER_DRAFT_PLACE.INBOX }
>;

function draftWithoutLapsedPicks(
  draft: ListedComposerDraft,
  item: Pick<InboxItem, "revision" | "status"> | undefined,
): ListedComposerDraft {
  if (
    draft.place.kind !== COMPOSER_DRAFT_PLACE.INBOX ||
    item === undefined ||
    !draftHasPicks(draft)
  ) {
    return draft;
  }

  const standing = item.status === INBOX_STATUS.OPEN && draft.revision === item.revision;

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

export function mergeWorkspaceDrafts(input: {
  readonly workspaceId: string;
  readonly cloud: readonly ComposerDraftRow[];
  readonly local: readonly ListedComposerDraft[];
  readonly clearedLocal?: ReadonlyMap<string, number> | undefined;
  readonly agentIds: ReadonlySet<string>;
  readonly inboxOn: boolean;
  readonly inboxItemOf?:
    | ((place: InboxDraftPlace) => Pick<InboxItem, "revision" | "status"> | undefined)
    | undefined;
}): readonly ListedComposerDraft[] {
  const byKey = new Map<string, ListedComposerDraft>();

  for (const row of input.cloud) {
    if (row.workspaceId !== input.workspaceId) continue;
    const draft = cloudRowToDraft(row);

    if (draft === undefined) continue;
    const clearedAt = input.clearedLocal?.get(draft.placeKey);

    if (clearedAt !== undefined && draft.updatedAt <= clearedAt) continue;
    const prev = byKey.get(draft.placeKey);

    if (prev === undefined || draft.updatedAt > prev.updatedAt) byKey.set(draft.placeKey, draft);
  }

  for (const draft of input.local) {
    const prev = byKey.get(draft.placeKey);

    if (prev === undefined || draft.updatedAt >= prev.updatedAt || draft.attachmentCount > 0) {
      byKey.set(draft.placeKey, draft);
    }
  }

  const kept: ListedComposerDraft[] = [];

  for (const raw of byKey.values()) {
    const draft =
      input.inboxItemOf !== undefined && raw.place.kind === COMPOSER_DRAFT_PLACE.INBOX
        ? draftWithoutLapsedPicks(raw, input.inboxItemOf(raw.place))
        : raw;

    if (
      draftHasContent(draft) &&
      input.agentIds.has(draft.place.agentId) &&
      (input.inboxOn || draft.place.kind !== COMPOSER_DRAFT_PLACE.INBOX)
    ) {
      kept.push(draft);
    }
  }

  return sortComposerDrafts(kept);
}
