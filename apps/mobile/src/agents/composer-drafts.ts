import {
  type AgentAttachment,
  inlineAttachmentsOf,
  type MessageAttachment,
} from "@repo/features/agent-wire";
import type { AgentDraftPicks } from "@repo/features/composer-draft-sync";
import {
  COMPOSER_DRAFT_PLACE,
  type ComposerDraftPlace,
  composerDraftPlaceKey,
} from "@repo/features/composer-draft-wire";
import { draftHasContent, type ListedComposerDraft } from "@repo/features/drafts-sent-model";
import { draftHoldsPicks } from "@repo/features/inbox-draft";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import {
  composerDrafts,
  type Draft,
  draftIn,
  EMPTY_DRAFT,
  type KeptDraft,
  withoutPicks,
} from "@repo/host/composer-drafts";
import { createStore, type ReadonlyStore, useSelector } from "@tanstack/react-store";
import { Equal } from "effect";
import {
  DEVICE_DRAFT_STORAGE,
  type DraftStores,
  draftStores,
  forgetDraftsKept,
  isDevicePlace,
  type KeptUndeliveredFiles,
  keepDraftsIn,
  layUnderWritten,
} from "../kept-draft-files.js";
import type { HeldPicture } from "../use-attached-pictures.js";

const DRAFTS = composerDrafts(DEVICE_DRAFT_STORAGE);

export const restedDrafts = DRAFTS.rested;

export interface UnsentDraft {
  readonly words: string;
}

export type PictureOf = (file: AgentAttachment) => HeldPicture;

export function agentDraftPlace(agentId: string, thread: string | undefined) {
  return {
    kind: COMPOSER_DRAFT_PLACE.AGENT,
    taskId: null,
    agentId,
    ...(thread === undefined ? undefined : { thread }),
  } as const;
}

export function draftAt(
  place: ComposerDraftPlace,
  drafts: readonly KeptDraft[] = DRAFTS.drafts.state,
): Draft {
  return draftIn(drafts, standingPlace(place, drafts));
}

function standingPlace(
  place: ComposerDraftPlace,
  drafts: readonly KeptDraft[],
): ComposerDraftPlace {
  const key = composerDraftPlaceKey(place);

  for (const { place: held } of drafts) {
    if (isDevicePlace(held) && composerDraftPlaceKey(held) === key) return held;
  }

  return place;
}

export function derived<T>(read: () => T): ReadonlyStore<T> {
  return createStore((was?: T) => {
    const now = read();

    return was !== undefined && Equal.equals(was, now) ? was : now;
  });
}

function listedDraftOf(kept: KeptDraft): readonly ListedComposerDraft[] {
  const { place, text, attachments, choices, values, steps, press, revision } = kept;

  if (!isDevicePlace(place)) return [];

  const listed: ListedComposerDraft = {
    placeKey: composerDraftPlaceKey(place),
    place,
    text,
    attachmentCount: attachments.length,
    choices,
    values,
    ...(steps === undefined ? undefined : { steps }),
    ...(press === undefined ? undefined : { press }),
    ...(revision === undefined ? undefined : { revision }),
    updatedAt: kept.updatedAt ?? 0,
  };

  return draftHasContent(listed) ? [listed] : [];
}

export function listedDrafts(
  kind: ComposerDraftPlace["kind"],
): ReadonlyStore<readonly ListedComposerDraft[]> {
  return derived(() =>
    restedDrafts.state.filter((kept) => kept.place.kind === kind).flatMap(listedDraftOf),
  );
}

export function agentsOf(
  drafts: ReadonlyStore<readonly ListedComposerDraft[]>,
): ReadonlyStore<ReadonlySet<string>> {
  return derived(() => new Set(drafts.state.map((draft) => draft.place.agentId)));
}

const agentDrafts = listedDrafts(COMPOSER_DRAFT_PLACE.AGENT);

const draftedAgents = agentsOf(agentDrafts);

const picksHeld = derived(() =>
  agentDrafts.state.some((draft) => threadOf(draft.place) !== undefined && draftHoldsPicks(draft)),
);

function threadOf(place: ComposerDraftPlace): string | undefined {
  return place.kind === COMPOSER_DRAFT_PLACE.AGENT ? place.thread : undefined;
}

export function useDraftedThreads(agentId: string): ReadonlySet<string> {
  return useSelector(
    agentDrafts,
    (drafts): ReadonlySet<string> =>
      new Set(
        drafts
          .filter((draft) => draft.place.agentId === agentId)
          .flatMap((draft) => threadOf(draft.place) ?? []),
      ),
    { compare: Equal.equals },
  );
}

export function heardDrafts(listener: () => void): () => void {
  return restedDrafts.subscribe(listener).unsubscribe;
}

export function localAgentDrafts(): readonly ListedComposerDraft[] {
  return agentDrafts.state;
}

export function useLocalAgentDrafts(): readonly ListedComposerDraft[] {
  return useSelector(agentDrafts);
}

export function localDraftAgents(): ReadonlySet<string> {
  return draftedAgents.state;
}

export function useLocalDraftAgents(): ReadonlySet<string> {
  return useSelector(draftedAgents);
}

export function useLocalPicksHeld(): boolean {
  return useSelector(picksHeld);
}

function samePicks(one: Draft, other: Draft): boolean {
  return (
    one.revision === other.revision &&
    one.press === other.press &&
    Equal.equals(one.choices, other.choices) &&
    Equal.equals(one.values, other.values) &&
    Equal.equals(one.steps ?? [], other.steps ?? [])
  );
}

function sameFiles(
  one: readonly MessageAttachment[],
  other: readonly MessageAttachment[],
): boolean {
  return one.length === other.length && one.every((file, at) => file === other[at]);
}

function stamped(was: Draft, next: Draft): Draft {
  const edited =
    (next.text !== was.text && next.text.trim() !== "") ||
    (next.attachments.length > 0 && !sameFiles(was.attachments, next.attachments)) ||
    (draftHoldsPicks(next) && !samePicks(was, next));

  return edited ? { ...next, updatedAt: Date.now() } : next;
}

function same(was: Draft, next: Draft): boolean {
  return (
    was.text === next.text && sameFiles(was.attachments, next.attachments) && samePicks(was, next)
  );
}

function changeDraft(place: ComposerDraftPlace, change: (was: Draft) => Draft): boolean {
  const at = standingPlace(place, DRAFTS.drafts.state);
  const was = draftAt(at);
  const next = change(was);

  if (same(was, next)) return false;
  DRAFTS.update(at, () => stamped(was, next));

  return true;
}

export function editDraft(place: ComposerDraftPlace, change: (was: Draft) => Draft): void {
  if (changeDraft(place, change)) DRAFTS.store();
}

let boxWriting = false;

function writeFromBox(write: () => void): void {
  boxWriting = true;

  try {
    write();
  } finally {
    boxWriting = false;
  }
}

export function heardAgentDraft(
  agentId: string,
  thread: string | undefined,
  listener: (words: string) => void,
): () => void {
  const place = agentDraftPlace(agentId, thread);
  let was = draftAt(place);

  return DRAFTS.drafts.subscribe((drafts) => {
    const now = draftAt(place, drafts);
    const moved = now.text !== was.text || !sameFiles(now.attachments, was.attachments);
    was = now;

    if (moved && !boxWriting) listener(now.text);
  }).unsubscribe;
}

export function keptPicks(agentId: string, thread: string): AgentDraftPicks | undefined {
  const draft = draftAt(agentDraftPlace(agentId, thread));
  const { choices, values, steps, press, revision } = draft;

  return draftHoldsPicks(draft)
    ? { picks: { choices, values, steps, press }, revision }
    : undefined;
}

export function lapseThreadPicks(
  items: readonly Pick<InboxItem, "agentId" | "chatThread" | "revision" | "status">[],
): void {
  for (const kept of DRAFTS.drafts.state) {
    const { place, revision } = kept;

    if (!isDevicePlace(place) || threadOf(place) === undefined || !draftHoldsPicks(kept)) continue;

    const asked = items.filter(
      (item) => item.agentId === place.agentId && item.chatThread === threadOf(place),
    );

    const gone =
      asked.length > 0 &&
      asked.every((item) => revision === undefined || item.revision >= revision) &&
      !asked.some((item) => item.status === INBOX_STATUS.OPEN && item.revision === revision);

    if (gone) editDraft(place, withoutPicks);
  }
}

export function foldThreadAsks(items: readonly InboxItem[]): void {
  lapseThreadPicks(items);
  DRAFTS.foldAsks(items);
  DRAFTS.store();
}

export function keptDraft(agentId: string, thread: string | undefined): UnsentDraft | undefined {
  const { text } = draftAt(agentDraftPlace(agentId, thread));

  return text === "" ? undefined : { words: text };
}

export function clearSentAgentDraft(agentId: string, thread: string | undefined): void {
  writeFromBox(() => editDraft(agentDraftPlace(agentId, thread), () => EMPTY_DRAFT));
}

export function discardDraft(place: ComposerDraftPlace): void {
  editDraft(place, () => EMPTY_DRAFT);
}

export function keepTypedDraft(
  agentId: string,
  thread: string | undefined,
  draft: UnsentDraft | undefined,
): void {
  writeFromBox(() => {
    changeDraft(agentDraftPlace(agentId, thread), (was) => ({ ...was, text: draft?.words ?? "" }));
  });
}

const pictures = new WeakMap<AgentAttachment, HeldPicture>();

export function keptPictures(
  agentId: string,
  thread: string | undefined,
  pictureOf: PictureOf,
): readonly HeldPicture[] {
  return inlineAttachmentsOf(draftAt(agentDraftPlace(agentId, thread)).attachments).map((file) => {
    const picture = pictures.get(file) ?? pictureOf(file);
    pictures.set(file, picture);

    return picture;
  });
}

export function keepPictures(
  agentId: string,
  thread: string | undefined,
  held: readonly HeldPicture[],
): void {
  for (const picture of held) pictures.set(picture.file, picture);

  writeFromBox(() =>
    editDraft(agentDraftPlace(agentId, thread), (was) => ({
      ...was,
      attachments: held.map((picture) => picture.file),
    })),
  );
}

export function followDraftsAccount(accountId: string, stores: DraftStores): void {
  keepDraftsIn(accountId, stores);
  DRAFTS.own({ id: accountId });
}

export async function restoreDrafts(
  stores: DraftStores,
  idle: () => Promise<void>,
): Promise<readonly KeptUndeliveredFiles[]> {
  await idle();

  if (draftStores() !== stores) return [];

  const [words, files, undelivered] = await Promise.all([
    stores.words.read(),
    stores.files.read(),
    stores.undelivered.read(),
  ]);

  await idle();

  if (draftStores() !== stores) return [];
  DRAFTS.store();
  layUnderWritten(words, files);

  return undelivered;
}

export function forgetDraftsAccount(): void {
  DRAFTS.own(undefined);
  forgetDraftsKept();
}
