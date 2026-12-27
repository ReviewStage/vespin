import {
  type AgentDraftPicks,
  type AgentDraftPlace,
  withLocalAttachmentMarkers,
} from "@repo/features/composer-draft-sync";
import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { draftHasContent, type ListedComposerDraft } from "@repo/features/drafts-sent-model";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { draftStores, type KeptDraftWords, listedDraftsKept } from "../kept-draft-files.js";
import type { HeldPicture } from "../use-attached-pictures.js";

export interface UnsentDraft {
  readonly words: string;
}

const unsentWords = new Map<string, UnsentDraft>();

const unsentReplies = new Map<string, Map<string, UnsentDraft>>();

const unsentPictures = new Map<string, readonly HeldPicture[]>();

const unsentReplyPictures = new Map<string, Map<string, readonly HeldPicture[]>>();

const unsentReplyPicks = new Map<string, Map<string, AgentDraftPicks>>();

const unsentUpdatedAt = new Map<string, number>();

export const NO_LOCAL_DRAFTS: readonly ListedComposerDraft[] = [];

let localAgentDraftsSnapshot = NO_LOCAL_DRAFTS;

const keepListedDrafts = listedDraftsKept();

function agentDraftPlace(agentId: string, thread: string | undefined) {
  return {
    kind: COMPOSER_DRAFT_PLACE.AGENT,
    taskId: null,
    agentId,
    ...(thread === undefined ? undefined : { thread }),
  } as const;
}

function agentDraftKey(agentId: string, thread: string | undefined): string {
  return composerDraftPlaceKey(agentDraftPlace(agentId, thread));
}

function buildLocalAgentDrafts(): readonly ListedComposerDraft[] {
  const entries: ListedComposerDraft[] = [];
  const agents = new Set([...unsentWords.keys(), ...unsentPictures.keys()]);

  for (const agentId of agents) {
    const place = { kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: null, agentId } as const;
    const placeKey = composerDraftPlaceKey(place);
    const text = unsentWords.get(agentId)?.words ?? "";
    const attachmentCount = unsentPictures.get(agentId)?.length ?? 0;

    const draft: ListedComposerDraft = {
      placeKey,
      place,
      text,
      attachmentCount,
      choices: [],
      values: [],
      updatedAt: unsentUpdatedAt.get(placeKey) ?? 0,
    };

    if (draftHasContent(draft)) entries.push(draft);
  }

  const replyAgents = new Set([
    ...unsentReplies.keys(),
    ...unsentReplyPictures.keys(),
    ...unsentReplyPicks.keys(),
  ]);

  for (const agentId of replyAgents) {
    const threadIds = new Set([
      ...(unsentReplies.get(agentId)?.keys() ?? []),
      ...(unsentReplyPictures.get(agentId)?.keys() ?? []),
      ...(unsentReplyPicks.get(agentId)?.keys() ?? []),
    ]);

    for (const thread of threadIds) {
      const place = { kind: COMPOSER_DRAFT_PLACE.AGENT, taskId: null, agentId, thread } as const;
      const placeKey = composerDraftPlaceKey(place);
      const text = unsentReplies.get(agentId)?.get(thread)?.words ?? "";
      const attachmentCount = unsentReplyPictures.get(agentId)?.get(thread)?.length ?? 0;
      const picked = unsentReplyPicks.get(agentId)?.get(thread);
      const steps = picked?.picks.steps;
      const press = picked?.picks.press;
      const revision = picked?.revision;

      const draft: ListedComposerDraft = {
        placeKey,
        place,
        text,
        attachmentCount,
        choices: picked?.picks.choices ?? [],
        values: picked?.picks.values ?? [],
        ...(steps === undefined ? undefined : { steps }),
        ...(press === undefined ? undefined : { press }),
        ...(revision === undefined ? undefined : { revision }),
        updatedAt: unsentUpdatedAt.get(placeKey) ?? 0,
      };

      if (draftHasContent(draft)) entries.push(draft);
    }
  }

  return entries.length === 0 ? NO_LOCAL_DRAFTS : entries;
}

type DraftListener = (words: string, pictures: readonly HeldPicture[] | undefined) => void;

const agentListeners = new Map<string, Set<DraftListener>>();

const replyListeners = new Map<string, Map<string, Set<DraftListener>>>();

let wasSignedIn = false;

const draftListeners = new Set<() => void>();

const NO_DRAFTED: ReadonlySet<string> = new Set();

let draftedThreads = new Map<string, ReadonlySet<string>>();

let draftedAgents: ReadonlySet<string> = NO_DRAFTED;

function hasWords(words: string | undefined): boolean {
  return words !== undefined && /\S/u.test(words);
}

function threadsHeld(agentId: string): ReadonlySet<string> {
  const worded = [...(unsentReplies.get(agentId)?.entries() ?? [])].flatMap(([thread, draft]) =>
    hasWords(draft.words) ? [thread] : [],
  );

  const pictured = [...(unsentReplyPictures.get(agentId)?.keys() ?? [])];
  const picked = [...(unsentReplyPicks.get(agentId)?.keys() ?? [])];

  const held = new Set([...worded, ...pictured, ...picked]);

  return held.size === 0 ? NO_DRAFTED : held;
}

function sameMembers(one: ReadonlySet<string>, other: ReadonlySet<string>): boolean {
  return one.size === other.size && [...one].every((member) => other.has(member));
}

const TYPING_PAUSE_MS = 250;

let typedUntold: (() => void) | undefined;

function draftTyped(): void {
  typedUntold?.();
  const timer = setTimeout(draftsChanged, TYPING_PAUSE_MS);

  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "inactive" || state === "background") draftsChanged();
  });

  typedUntold = () => {
    clearTimeout(timer);
    subscription.remove();
    typedUntold = undefined;
  };
}

function draftsChanged(): void {
  typedUntold?.();

  const agents = new Set([
    ...unsentReplies.keys(),
    ...unsentReplyPictures.keys(),
    ...unsentReplyPicks.keys(),
    ...draftedThreads.keys(),
  ]);

  draftedThreads = new Map(
    [...agents].flatMap((agentId) => {
      const now = threadsHeld(agentId);
      const was = draftedThreads.get(agentId);

      if (now === NO_DRAFTED) return [];

      return [[agentId, was !== undefined && sameMembers(was, now) ? was : now] as const];
    }),
  );

  localAgentDraftsSnapshot = buildLocalAgentDrafts();
  keepListedDrafts(localAgentDraftsSnapshot);

  const drafting = new Set(localAgentDraftsSnapshot.map((draft) => draft.place.agentId));

  if (!sameMembers(draftedAgents, drafting)) {
    draftedAgents = drafting.size === 0 ? NO_DRAFTED : drafting;
  }

  for (const listener of draftListeners) listener();
}

export function heardDrafts(listener: () => void): () => void {
  draftListeners.add(listener);

  return () => draftListeners.delete(listener);
}

export function useDraftedThreads(agentId: string): ReadonlySet<string> {
  return useSyncExternalStore(heardDrafts, () => draftedThreads.get(agentId) ?? NO_DRAFTED);
}

export function localAgentDrafts(): readonly ListedComposerDraft[] {
  return localAgentDraftsSnapshot;
}

export function useLocalAgentDrafts(): readonly ListedComposerDraft[] {
  return useSyncExternalStore(heardDrafts, localAgentDrafts);
}

export function localDraftAgents(): ReadonlySet<string> {
  return draftedAgents;
}

export function useLocalDraftAgents(): ReadonlySet<string> {
  return useSyncExternalStore(heardDrafts, localDraftAgents);
}

export function useLocalPicksHeld(): boolean {
  return useSyncExternalStore(heardDrafts, () => unsentReplyPicks.size > 0);
}

function tellBox(
  agentId: string,
  thread: string | undefined,
  words: string,
  pictures?: readonly HeldPicture[],
): void {
  const listeners =
    thread === undefined ? agentListeners.get(agentId) : replyListeners.get(agentId)?.get(thread);

  if (listeners === undefined) return;

  for (const listener of listeners) listener(words, pictures);
}

export function heardAgentDraft(
  agentId: string,
  thread: string | undefined,
  listener: DraftListener,
): () => void {
  if (thread === undefined) {
    const held = agentListeners.get(agentId) ?? new Set<DraftListener>();
    held.add(listener);
    agentListeners.set(agentId, held);

    return () => {
      held.delete(listener);

      if (held.size === 0) agentListeners.delete(agentId);
    };
  }

  const byThread = replyListeners.get(agentId) ?? new Map<string, Set<DraftListener>>();
  const held = byThread.get(thread) ?? new Set<DraftListener>();
  held.add(listener);
  byThread.set(thread, held);
  replyListeners.set(agentId, byThread);

  return () => {
    held.delete(listener);

    if (held.size === 0) byThread.delete(thread);

    if (byThread.size === 0) replyListeners.delete(agentId);
  };
}

function samePicks(one: AgentDraftPicks | undefined, other: AgentDraftPicks | undefined): boolean {
  if (one === undefined || other === undefined) return one === other;

  return (
    one.revision === other.revision &&
    JSON.stringify([one.picks.choices, one.picks.values, one.picks.steps, one.picks.press]) ===
      JSON.stringify([
        other.picks.choices,
        other.picks.values,
        other.picks.steps,
        other.picks.press,
      ])
  );
}

function holdPicks(agentId: string, thread: string, picked: AgentDraftPicks | undefined): boolean {
  const byThread = unsentReplyPicks.get(agentId) ?? new Map<string, AgentDraftPicks>();

  if (samePicks(byThread.get(thread), picked)) return false;

  if (picked === undefined) byThread.delete(thread);
  else byThread.set(thread, picked);

  if (byThread.size === 0) unsentReplyPicks.delete(agentId);
  else unsentReplyPicks.set(agentId, byThread);

  return true;
}

function picksHeld(agentId: string, thread: string | undefined): boolean {
  return thread !== undefined && keptPicks(agentId, thread) !== undefined;
}

export function keptPicks(agentId: string, thread: string): AgentDraftPicks | undefined {
  return unsentReplyPicks.get(agentId)?.get(thread);
}

export function keepPicks(
  agentId: string,
  thread: string,
  picked: AgentDraftPicks | undefined,
): void {
  if (!holdPicks(agentId, thread, picked)) return;
  const key = agentDraftKey(agentId, thread);

  if (picked !== undefined) {
    unsentUpdatedAt.set(key, Date.now());
  }

  draftsChanged();
}

export function lapseThreadPicks(
  items: readonly Pick<InboxItem, "agentId" | "chatThread" | "revision" | "status">[],
): void {
  const lapsed = [...unsentReplyPicks].flatMap(([agentId, byThread]) =>
    [...byThread].flatMap(([thread, { revision }]) => {
      const asked = items.filter((item) => item.agentId === agentId && item.chatThread === thread);

      const gone =
        asked.length > 0 &&
        asked.every((item) => revision === undefined || item.revision >= revision) &&
        !asked.some((item) => item.status === INBOX_STATUS.OPEN && item.revision === revision);

      return gone ? [{ agentId, thread }] : [];
    }),
  );

  for (const { agentId, thread } of lapsed) holdPicks(agentId, thread, undefined);

  if (lapsed.length > 0) draftsChanged();
}

export function standingPicks(
  agentId: string,
  thread: string,
  item: Pick<InboxItem, "revision" | "status"> | undefined,
): AgentDraftPicks | undefined {
  const picked = keptPicks(agentId, thread);

  return item?.status === INBOX_STATUS.OPEN && picked?.revision === item.revision
    ? picked
    : undefined;
}

export function tellThreadBox(agentId: string, thread: string): void {
  tellBox(agentId, thread, keptDraft(agentId, thread)?.words ?? "", keptPictures(agentId, thread));
}

export function keptDraft(agentId: string, thread: string | undefined): UnsentDraft | undefined {
  return thread === undefined ? unsentWords.get(agentId) : unsentReplies.get(agentId)?.get(thread);
}

export function clearSentAgentDraft(agentId: string, thread: string | undefined): void {
  const key = agentDraftKey(agentId, thread);

  if (keptPictures(agentId, thread).length > 0) {
    draftStores().files.write(key, undefined);
  }

  if (thread === undefined) {
    unsentWords.delete(agentId);
    unsentPictures.delete(agentId);
  } else {
    const replies = unsentReplies.get(agentId);
    replies?.delete(thread);

    if (replies !== undefined && replies.size === 0) unsentReplies.delete(agentId);

    const pictures = unsentReplyPictures.get(agentId);
    pictures?.delete(thread);

    if (pictures !== undefined && pictures.size === 0) unsentReplyPictures.delete(agentId);
    holdPicks(agentId, thread, undefined);
  }

  unsentUpdatedAt.delete(key);
  draftsChanged();
}

export function discardAgentDraft(agentId: string, thread: string | undefined): void {
  clearSentAgentDraft(agentId, thread);
  tellBox(agentId, thread, "", []);
}

export function keepDraft(
  agentId: string,
  thread: string | undefined,
  draft: UnsentDraft | undefined,
): void {
  if (holdWords(agentId, thread, draft, true)) draftsChanged();
}

export function keepTypedDraft(
  agentId: string,
  thread: string | undefined,
  draft: UnsentDraft | undefined,
): void {
  if (holdWords(agentId, thread, draft, true)) draftTyped();
}

function holdWords(
  agentId: string,
  thread: string | undefined,
  draft: UnsentDraft | undefined,
  localEdit: boolean,
): boolean {
  const key = agentDraftKey(agentId, thread);
  const was = keptDraft(agentId, thread);
  const wordsChanged = was?.words !== draft?.words;
  const nowWorded = hasWords(draft?.words);

  if (wordsChanged) {
    if (nowWorded) {
      if (localEdit) unsentUpdatedAt.set(key, Date.now());
    } else if (keptPictures(agentId, thread).length === 0 && !picksHeld(agentId, thread)) {
      unsentUpdatedAt.delete(key);
    }
  }

  if (thread === undefined) {
    if (draft === undefined) unsentWords.delete(agentId);
    else unsentWords.set(agentId, draft);

    return wordsChanged;
  }

  const replies = unsentReplies.get(agentId) ?? new Map<string, UnsentDraft>();

  if (draft === undefined) replies.delete(thread);
  else replies.set(thread, draft);

  if (replies.size === 0) unsentReplies.delete(agentId);
  else unsentReplies.set(agentId, replies);

  return wordsChanged;
}

export function keptPictures(agentId: string, thread: string | undefined): readonly HeldPicture[] {
  return (
    (thread === undefined
      ? unsentPictures.get(agentId)
      : unsentReplyPictures.get(agentId)?.get(thread)) ?? []
  );
}

export function keepPictures(
  agentId: string,
  thread: string | undefined,
  pictures: readonly HeldPicture[],
): void {
  const key = agentDraftKey(agentId, thread);
  const was = keptPictures(agentId, thread);

  const same =
    pictures.length === was.length &&
    pictures.every((picture, at) => picture.file === was[at]?.file);

  if (!same) {
    draftStores().files.write(
      key,
      pictures.length === 0
        ? undefined
        : {
            place: agentDraftPlace(agentId, thread),
            files: pictures.map((picture) => picture.file),
            updatedAt: Date.now(),
          },
    );
  }

  holdPictures(agentId, thread, pictures, key, !same);
}

export function restoreKeptDraft(place: AgentDraftPlace, kept: KeptDraftWords): void {
  const { agentId, thread } = place;
  const key = agentDraftKey(agentId, thread);

  if (typedUntold !== undefined) draftsChanged();

  if (localAgentDraftsSnapshot.some((draft) => draft.placeKey === key)) return;
  const { text, choices, values, steps, press, revision, updatedAt } = kept;
  const picks = { choices, values, steps, press };
  unsentUpdatedAt.set(key, updatedAt);

  if (thread !== undefined && draftHasContent({ ...picks, text: "", attachmentCount: 0 })) {
    holdPicks(agentId, thread, { picks, revision });
  }

  if (text !== "") holdWords(agentId, thread, { words: text }, false);
  draftsChanged();
  tellBox(agentId, thread, text);
}

export function restoreKeptPictures(
  agentId: string,
  thread: string | undefined,
  pictures: readonly HeldPicture[],
  updatedAt: number,
): void {
  if (pictures.length === 0 || keptPictures(agentId, thread).length > 0) return;
  const key = agentDraftKey(agentId, thread);
  const stamped = unsentUpdatedAt.get(key);
  holdPictures(agentId, thread, pictures, key, false);
  unsentUpdatedAt.set(key, Math.max(updatedAt, stamped ?? 0));
  draftsChanged();
  const existing = keptDraft(agentId, thread);

  const words = withLocalAttachmentMarkers(
    existing?.words ?? "",
    pictures.map((picture) => picture.file.name),
  );

  if (existing?.words === words) return;

  if (holdWords(agentId, thread, { words }, false)) draftsChanged();

  tellBox(agentId, thread, words);
}

function holdPictures(
  agentId: string,
  thread: string | undefined,
  pictures: readonly HeldPicture[],
  key: string,
  edited: boolean,
): void {
  if (pictures.length > 0) {
    if (edited) unsentUpdatedAt.set(key, Date.now());
  } else if (!hasWords(keptDraft(agentId, thread)?.words) && !picksHeld(agentId, thread)) {
    unsentUpdatedAt.delete(key);
  }

  if (thread === undefined) {
    if (pictures.length === 0) unsentPictures.delete(agentId);
    else unsentPictures.set(agentId, pictures);

    draftsChanged();

    return;
  }

  const held = unsentReplyPictures.get(agentId) ?? new Map<string, readonly HeldPicture[]>();

  if (pictures.length === 0) held.delete(thread);
  else held.set(thread, pictures);

  if (held.size === 0) unsentReplyPictures.delete(agentId);
  else unsentReplyPictures.set(agentId, held);

  draftsChanged();
}

export function clearAgentDrafts(): void {
  unsentWords.clear();
  unsentReplies.clear();
  unsentPictures.clear();
  unsentReplyPictures.clear();
  unsentReplyPicks.clear();
  unsentUpdatedAt.clear();
  draftsChanged();
}

export function followDraftsAccount(signedIn: boolean): void {
  if (wasSignedIn && !signedIn) {
    const { words, files } = draftStores();
    words.forget();
    files.forget();
    clearAgentDrafts();
  }

  wasSignedIn = signedIn;
}

export function useComposerDraftsSignOut(signedIn: boolean): void {
  useEffect(() => followDraftsAccount(signedIn), [signedIn]);
}
