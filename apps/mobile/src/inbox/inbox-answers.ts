import { inlineAttachmentsOf } from "@repo/features/agent-wire";
import type { AgentDraftPlace, InboxDraftPlace } from "@repo/features/composer-draft-sync";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import type { ListedComposerDraft } from "@repo/features/drafts-sent-model";
import { draftHoldsPicks, EMPTY_INBOX_DRAFT, type InboxDraft } from "@repo/features/inbox-draft";
import type { ThreadPushPress } from "@repo/features/inbox-push-wire";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import type { InboxSending } from "@repo/features/inbox-writes";
import type { Draft } from "@repo/host/composer-drafts";
import { createStore, Store, useSelector } from "@tanstack/react-store";
import { onAccountEnd } from "../account-session.js";
import {
  agentDraftPlace,
  agentsOf,
  derived,
  discardDraft,
  draftAt,
  editDraft,
  listedDrafts,
  restedDrafts,
} from "../agents/composer-drafts.js";

export interface InboxSends {
  readonly sending: ReadonlyMap<string, InboxSending>;
  readonly note: string | undefined;
  readonly pressed?: ThreadPushPress;
  readonly nodding?: string | undefined;
  readonly startOut?: string | undefined;
  readonly edited?: { readonly key: string; readonly words: string } | undefined;
  readonly taken?: ReadonlySet<string>;
}

export interface InboxAnswer extends InboxSends {
  readonly draft: InboxDraft;
}

export type ThreadPlace = AgentDraftPlace & { readonly thread: string };

export type AskPlace = InboxDraftPlace | ThreadPlace;

const NO_SENDS: InboxSends = { sending: new Map(), note: undefined };

const sends = new Store<ReadonlyMap<string, InboxSends>>(new Map());

onAccountEnd(() => sends.setState(() => new Map()));

const inboxDrafts = listedDrafts(COMPOSER_DRAFT_PLACE.INBOX);

const inboxDraftAgents = agentsOf(inboxDrafts);

export function inboxDraftIdsOf(drafts: readonly ListedComposerDraft[]): readonly string[] {
  return drafts.flatMap(({ place }) =>
    place.kind === COMPOSER_DRAFT_PLACE.INBOX ? [place.itemId] : [],
  );
}

const inboxDraftIds = derived(() => inboxDraftIdsOf(inboxDrafts.state));

export interface ThreadSends {
  readonly sending: InboxSends["sending"];
  readonly taken: InboxSends["taken"];
}

function sameSends(
  one: ReadonlyMap<string, ThreadSends>,
  other: ReadonlyMap<string, ThreadSends>,
): boolean {
  return (
    one.size === other.size &&
    [...one].every(([itemId, { sending, taken }]) => {
      const next = other.get(itemId);

      return next?.sending === sending && next.taken === taken;
    })
  );
}

export const inboxSends = createStore(
  (was?: ReadonlyMap<string, ThreadSends>): ReadonlyMap<string, ThreadSends> => {
    const now = new Map(
      [...sends.state].flatMap(([itemId, { sending, taken }]) =>
        sending.size === 0 ? [] : [[itemId, { sending, taken }] as const],
      ),
    );

    return was !== undefined && sameSends(was, now) ? was : now;
  },
);

export function inboxSendsOf(itemId: string): InboxSends {
  return sends.state.get(itemId) ?? NO_SENDS;
}

export function changeInboxSends(itemId: string, change: (was: InboxSends) => InboxSends): void {
  const was = inboxSendsOf(itemId);
  const next = change(was);

  if (next !== was) sends.setState((all) => new Map(all).set(itemId, next));
}

export function useInboxSends<T>(itemId: string, select: (held: InboxSends) => T): T {
  return useSelector(sends, (all) => select(all.get(itemId) ?? NO_SENDS));
}

export function threadAskOf(item: {
  readonly agentId: string;
  readonly chatThread?: string | undefined;
}): ThreadPlace | undefined {
  return item.chatThread === undefined
    ? undefined
    : { ...agentDraftPlace(item.agentId, undefined), thread: item.chatThread };
}

type AskedItem = Pick<InboxItem, "id" | "agentId" | "chatThread" | "revision" | "status">;

function askPlaceOf(item: AskedItem): AskPlace {
  return (
    threadAskOf(item) ?? {
      kind: COMPOSER_DRAFT_PLACE.INBOX,
      taskId: null,
      agentId: item.agentId,
      itemId: item.id,
    }
  );
}

const shown = new WeakMap<Draft, InboxDraft>();

const shownWithoutPicks = new WeakMap<Draft, InboxDraft>();

function inboxDraftOf(item: AskedItem, draft: Draft): InboxDraft {
  const picksStand =
    item.chatThread === undefined ||
    (item.status === INBOX_STATUS.OPEN && draft.revision === item.revision);

  const known = picksStand ? shown : shownWithoutPicks;
  const was = known.get(draft);

  if (was !== undefined) return was;
  const { text, attachments, choices, values, steps, press } = draft;

  const now: InboxDraft = {
    ...EMPTY_INBOX_DRAFT,
    ...(picksStand ? { choices, values, steps, press } : undefined),
    note: text,
    attachments: inlineAttachmentsOf(attachments),
  };

  known.set(draft, now);

  return now;
}

export function inboxAnswerOf(item: AskedItem): InboxAnswer {
  return { ...inboxSendsOf(item.id), draft: inboxDraftOf(item, draftAt(askPlaceOf(item))) };
}

export function useInboxDraft(item: InboxItem): InboxDraft {
  return useSelector(restedDrafts, (drafts) =>
    inboxDraftOf(item, draftAt(askPlaceOf(item), drafts)),
  );
}

export function withoutInboxPicks(draft: InboxDraft): InboxDraft {
  return {
    ...EMPTY_INBOX_DRAFT,
    note: draft.note,
    attachments: draft.attachments,
  };
}

export function holdDraft(
  item: AskedItem,
  place: AskPlace,
  change: (
    was: InboxAnswer,
    revision: number | undefined,
  ) => { readonly answer: InboxAnswer; readonly revision: number | undefined },
): void {
  const now = inboxAnswerOf(item);
  const { answer, revision } = change(now, draftAt(place).revision);
  const { draft, ...held } = answer;
  changeInboxSends(item.id, () => held);

  if (draft === now.draft) return;
  editDraft(place, (was) => {
    const { note: text, attachments, choices, values, steps, press } = draft;

    return {
      ...was,
      text,
      attachments,
      choices,
      values,
      steps,
      press,
      revision: draftHoldsPicks(draft) ? revision : undefined,
    };
  });
}

export function discardInboxDraft(place: InboxDraftPlace): void {
  discardDraft(place);
  changeInboxSends(place.itemId, (was) => ({ ...was, note: undefined }));
}

export function useLocalInboxDrafts(): readonly ListedComposerDraft[] {
  return useSelector(inboxDrafts);
}

export function localInboxDraftsNow(): readonly ListedComposerDraft[] {
  return inboxDrafts.state;
}

export function useLocalInboxDraftAgents(): ReadonlySet<string> {
  return useSelector(inboxDraftAgents);
}

export function useLocalInboxDraftIds(): readonly string[] {
  return useSelector(inboxDraftIds);
}
