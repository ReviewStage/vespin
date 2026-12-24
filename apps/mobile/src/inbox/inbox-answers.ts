import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  type InboxDraftPlace,
  withLocalAttachmentMarkers,
} from "@repo/features/composer-draft-sync";
import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { draftHasContent, type ListedComposerDraft } from "@repo/features/drafts-sent-model";
import {
  draftHoldsPicks,
  EMPTY_INBOX_DRAFT,
  foldedDraft,
  type InboxDraft,
} from "@repo/features/inbox-draft";
import type { ThreadPushPress } from "@repo/features/inbox-push-wire";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import type { InboxSending } from "@repo/features/inbox-writes";
import { leftAskWords } from "@repo/features/manager-chat-ask";
import { type HeldValue, heldValue, useHeldValue } from "@repo/ui-native/held-value";
import { Equal } from "effect";
import {
  clearSentAgentDraft,
  keepPicks,
  keptPicks,
  lapseThreadPicks,
  NO_LOCAL_DRAFTS,
} from "../agents/composer-drafts.js";
import { draftStores, type KeptDraftWords, listedDraftsKept } from "../kept-draft-files.js";
import {
  askHeldOf,
  clearAskDrafts,
  keepAskDraft,
  type PictureOf,
  picksOf,
  type ThreadPlace,
  threadAskDraft,
  threadAskOf,
} from "./ask-draft.js";

export interface InboxAnswer {
  readonly draft: InboxDraft;
  readonly sending: ReadonlyMap<string, InboxSending>;
  readonly note: string | undefined;
  readonly item?: InboxItem;
  readonly kept?:
    | {
        readonly place: InboxDraftPlace;
        readonly revision?: number | undefined;
        readonly updatedAt: number;
      }
    | undefined;
  readonly filesKept?:
    | { readonly place: InboxDraftPlace; readonly files: readonly AgentAttachment[] }
    | undefined;
  readonly pressed?: ThreadPushPress;
  readonly asNew?: boolean;
  readonly started?: {
    readonly key: string;
    readonly words: string;
    readonly attachments: readonly AgentAttachment[];
  };
  readonly nodding?: string | undefined;
  readonly startOut?: string | undefined;
  readonly edited?: { readonly key: string; readonly words: string } | undefined;
  readonly taken?: ReadonlySet<string>;
}

export type AskPlace = InboxDraftPlace | ThreadPlace;

type InboxAnswers = ReadonlyMap<string, InboxAnswer>;

type Readable<T> = Pick<HeldValue<T>, "subscribe" | "read">;

export const NO_ANSWER: InboxAnswer = {
  draft: EMPTY_INBOX_DRAFT,
  sending: new Map(),
  note: undefined,
};

const NO_ANSWERS: InboxAnswers = new Map();

const answers = heldValue(NO_ANSWERS);

function selected<T>(
  select: (all: InboxAnswers) => T,
  same: (one: T, other: T) => boolean,
): Readable<T> {
  let from = answers.read();
  let value = select(from);

  return {
    subscribe: answers.subscribe,
    read: () => {
      const all = answers.read();

      if (all !== from) {
        from = all;
        const next = select(all);

        if (!same(value, next)) value = next;
      }

      return value;
    },
  };
}

function draftsIn(all: InboxAnswers): readonly ListedComposerDraft[] {
  const drafts = [...all.values()].flatMap(({ draft, kept }): readonly ListedComposerDraft[] =>
    kept === undefined || inboxDraftIsEmpty(draft)
      ? []
      : [
          {
            placeKey: composerDraftPlaceKey(kept.place),
            place: kept.place,
            text: draft.note,
            attachmentCount: draft.attachments.length,
            choices: draft.choices,
            values: draft.values,
            ...(draft.steps === undefined ? undefined : { steps: draft.steps }),
            ...(draft.press === undefined ? undefined : { press: draft.press }),
            ...(kept.revision === undefined ? undefined : { revision: kept.revision }),
            updatedAt: kept.updatedAt,
          },
        ],
  );

  return drafts.length === 0 ? NO_LOCAL_DRAFTS : drafts;
}

const localInboxDrafts = selected(draftsIn, Equal.equals);

const inboxDraftAgents = selected<ReadonlySet<string>>(
  () => new Set(localInboxDrafts.read().map((draft) => draft.place.agentId)),
  Equal.equals,
);

export function inboxDraftIdsOf(drafts: readonly ListedComposerDraft[]): readonly string[] {
  return drafts.flatMap(({ place }) =>
    place.kind === COMPOSER_DRAFT_PLACE.INBOX ? [place.itemId] : [],
  );
}

const inboxDraftIds = selected(() => inboxDraftIdsOf(localInboxDrafts.read()), Equal.equals);

export interface ThreadSends {
  readonly sending: InboxAnswer["sending"];
  readonly taken: InboxAnswer["taken"];
}

export const inboxSends = selected<ReadonlyMap<string, ThreadSends>>(
  (all) =>
    new Map(
      [...all].flatMap(([itemId, { sending, taken }]) =>
        sending.size === 0 ? [] : [[itemId, { sending, taken }] as const],
      ),
    ),
  (one, other) =>
    one.size === other.size &&
    [...one].every(([itemId, { sending, taken }]) => {
      const next = other.get(itemId);

      return next?.sending === sending && next.taken === taken;
    }),
);

const keepListedInboxDrafts = listedDraftsKept();

function withFilesKept(answer: InboxAnswer): InboxAnswer {
  const { kept, filesKept } = answer;
  const files = kept === undefined ? [] : answer.draft.attachments;

  if (kept === undefined || files.length === 0) {
    if (filesKept === undefined) return answer;
    draftStores().files.write(composerDraftPlaceKey(filesKept.place), undefined);

    return { ...answer, filesKept: undefined };
  }

  if (filesKept?.files === files) return answer;
  const { place, updatedAt } = kept;
  draftStores().files.write(composerDraftPlaceKey(place), { place, files, updatedAt });

  return { ...answer, filesKept: { place, files } };
}

function publish(next: InboxAnswers): void {
  answers.set(next);
  keepListedInboxDrafts(localInboxDrafts.read());
}

export function inboxAnswerOf(itemId: string): InboxAnswer {
  return answers.read().get(itemId) ?? NO_ANSWER;
}

export function changeInboxAnswer(itemId: string, change: (was: InboxAnswer) => InboxAnswer): void {
  const was = inboxAnswerOf(itemId);
  const next = change(was);

  if (next === was) return;
  publish(new Map(answers.read()).set(itemId, withFilesKept(next)));
}

export function ownAnswerHeld(itemId: string): HeldValue<InboxAnswer> {
  return {
    subscribe: answers.subscribe,
    tell: answers.tell,
    read: () => inboxAnswerOf(itemId),
    set: (next) => changeInboxAnswer(itemId, () => next),
  };
}

export function answerHeldOf(item: InboxItem, pictureOf: PictureOf): HeldValue<InboxAnswer> {
  return askHeldOf(ownAnswerHeld(item.id), item, pictureOf);
}

function inboxDraftIsEmpty(draft: InboxDraft): boolean {
  return !draftHasContent({
    text: draft.note,
    attachmentCount: draft.attachments.length,
    choices: draft.choices,
    values: draft.values,
    steps: draft.steps,
    press: draft.press,
  });
}

export function withoutInboxPicks(draft: InboxDraft): InboxDraft {
  return {
    ...EMPTY_INBOX_DRAFT,
    note: draft.note,
    attachments: draft.attachments,
  };
}

function keepThreadPicks(
  place: ThreadPlace,
  draft: InboxDraft,
  revision: number | undefined,
): void {
  keepPicks(
    place.agentId,
    place.thread,
    draftHoldsPicks(draft) ? { picks: picksOf(draft), revision } : undefined,
  );
}

export function holdDraft(
  held: HeldValue<InboxAnswer>,
  place: AskPlace,
  change: (
    was: InboxAnswer,
    revision: number | undefined,
  ) => { readonly answer: InboxAnswer; readonly revision: number | undefined },
): void {
  const was = held.read();

  if (place.kind === COMPOSER_DRAFT_PLACE.AGENT) {
    const { answer, revision } = change(was, keptPicks(place.agentId, place.thread)?.revision);
    held.set(answer);
    keepThreadPicks(place, answer.draft, revision);

    return;
  }

  const { answer, revision } = change(was, was.kept?.revision);

  held.set({
    ...answer,
    kept: inboxDraftIsEmpty(answer.draft) ? undefined : { place, revision, updatedAt: Date.now() },
  });
}

export function settleDraft(
  held: HeldValue<InboxAnswer>,
  place: AskPlace,
  change: (was: InboxAnswer) => InboxAnswer,
  revision: number | undefined,
): void {
  holdDraft(held, place, (was) => ({ answer: change(was), revision }));

  if (place.kind === COMPOSER_DRAFT_PLACE.AGENT && inboxDraftIsEmpty(held.read().draft)) {
    clearSentAgentDraft(place.agentId, place.thread);
  }
}

export function discardInboxDraft(place: InboxDraftPlace): void {
  changeInboxAnswer(place.itemId, (was) => ({
    ...was,
    draft: EMPTY_INBOX_DRAFT,
    kept: undefined,
    note: undefined,
  }));
}

export function restoreKeptInboxDraft(
  place: InboxDraftPlace,
  words: KeptDraftWords,
  pictureOf: PictureOf,
): void {
  const { text, choices, values, steps, press, revision, updatedAt } = words;

  if (!inboxDraftIsEmpty(inboxAnswerOf(place.itemId).draft)) return;

  changeInboxAnswer(place.itemId, (was) => ({
    ...was,
    draft: { ...EMPTY_INBOX_DRAFT, note: text, choices, values, steps, press },
    kept: { place, revision, updatedAt },
  }));
  foldAskDraft(place.itemId, pictureOf);
}

export function restoreKeptInboxFiles(
  place: InboxDraftPlace,
  files: readonly AgentAttachment[],
  updatedAt: number,
  pictureOf: PictureOf,
): void {
  if (files.length === 0 || inboxAnswerOf(place.itemId).draft.attachments.length > 0) return;

  changeInboxAnswer(place.itemId, (was) => ({
    ...was,
    draft: {
      ...was.draft,
      note: withLocalAttachmentMarkers(
        was.draft.note,
        files.map((file) => file.name),
      ),
      attachments: files,
    },
    kept: was.kept ?? { place, updatedAt },
    filesKept: { place, files },
  }));
  foldAskDraft(place.itemId, pictureOf);
}

function foldAskDraft(itemId: string, pictureOf: PictureOf): void {
  const { item, kept, draft } = inboxAnswerOf(itemId);
  const at = item === undefined ? undefined : threadAskOf(item);

  if (item === undefined || at === undefined || kept === undefined) return;

  const standing = item.status === INBOX_STATUS.OPEN && kept.revision === item.revision;

  const left: InboxDraft = {
    ...(standing ? draft : withoutInboxPicks(draft)),
    note: leftAskWords(item, draft.note),
  };

  const was = threadAskDraft(at, item);

  const { text, revision, ...rest } = foldedDraft(
    { ...was, text: was.note, revision: keptPicks(at.agentId, at.thread)?.revision },
    { ...left, text: left.note, revision: kept.revision },
  );

  const folded: InboxDraft = { ...rest, note: text };

  changeInboxAnswer(itemId, (own) => ({ ...own, draft: EMPTY_INBOX_DRAFT, kept: undefined }));

  if (inboxDraftIsEmpty(left)) return;
  keepAskDraft(at, folded, pictureOf);
  keepThreadPicks(at, folded, revision);
}

export function placeThreadAsks(items: readonly InboxItem[], pictureOf: PictureOf): void {
  const threadItems = items.filter((item) => item.chatThread !== undefined);
  const moved = threadItems.filter((item) => inboxAnswerOf(item.id).item !== item);

  if (moved.length > 0) {
    publish(
      new Map([
        ...answers.read(),
        ...moved.map((item) => [item.id, { ...inboxAnswerOf(item.id), item }] as const),
      ]),
    );
  }

  for (const { id } of threadItems) foldAskDraft(id, pictureOf);

  lapseThreadPicks(items);
}

export function clearInboxAnswers(): void {
  for (const { filesKept } of answers.read().values()) {
    if (filesKept !== undefined) {
      draftStores().files.write(composerDraftPlaceKey(filesKept.place), undefined);
    }
  }

  clearAskDrafts();
  publish(NO_ANSWERS);
}

export function useLocalInboxDrafts(): readonly ListedComposerDraft[] {
  return useHeldValue(localInboxDrafts);
}

export const heardLocalInboxDrafts = localInboxDrafts.subscribe;

export const localInboxDraftsNow = localInboxDrafts.read;

export function useLocalInboxDraftAgents(): ReadonlySet<string> {
  return useHeldValue(inboxDraftAgents);
}

export function useLocalInboxDraftIds(): readonly string[] {
  return useHeldValue(inboxDraftIds);
}
