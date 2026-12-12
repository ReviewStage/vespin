import { withLocalAttachmentMarkers } from "@repo/features/composer-draft-sync";
import { useEffect, useSyncExternalStore } from "react";
import type { HeldPicture } from "../use-attached-pictures.js";

export interface UnsentDraft {
  readonly words: string;
  readonly laidFor: string | undefined;
}

const unsentWords = new Map<string, UnsentDraft>();

const unsentReplies = new Map<string, Map<string, UnsentDraft>>();

const unsentPictures = new Map<string, readonly HeldPicture[]>();

const unsentReplyPictures = new Map<string, Map<string, readonly HeldPicture[]>>();

type RemoteDraftListener = (words: string) => void;

const agentListeners = new Map<string, Set<RemoteDraftListener>>();

const replyListeners = new Map<string, Map<string, Set<RemoteDraftListener>>>();

let wasSignedIn = false;

const draftListeners = new Set<() => void>();

const NO_DRAFTED: ReadonlySet<string> = new Set();

let draftedThreads = new Map<string, ReadonlySet<string>>();

function hasWords(words: string | undefined): boolean {
  return words !== undefined && /\S/u.test(words);
}

function threadsHeld(agentId: string): ReadonlySet<string> {
  const worded = [...(unsentReplies.get(agentId)?.entries() ?? [])].flatMap(([thread, draft]) =>
    hasWords(draft.words) ? [thread] : [],
  );

  const pictured = [...(unsentReplyPictures.get(agentId)?.keys() ?? [])];

  const held = new Set([...worded, ...pictured]);

  return held.size === 0 ? NO_DRAFTED : held;
}

function sameThreads(one: ReadonlySet<string>, other: ReadonlySet<string>): boolean {
  return one.size === other.size && [...one].every((thread) => other.has(thread));
}

function draftsChanged(): void {
  const agents = new Set([
    ...unsentReplies.keys(),
    ...unsentReplyPictures.keys(),
    ...draftedThreads.keys(),
  ]);

  draftedThreads = new Map(
    [...agents].flatMap((agentId) => {
      const now = threadsHeld(agentId);
      const was = draftedThreads.get(agentId);

      if (now === NO_DRAFTED) return [];

      return [[agentId, was !== undefined && sameThreads(was, now) ? was : now] as const];
    }),
  );

  for (const listener of draftListeners) listener();
}

function heardDrafts(listener: () => void): () => void {
  draftListeners.add(listener);

  return () => draftListeners.delete(listener);
}

export function useDraftedThreads(agentId: string): ReadonlySet<string> {
  return useSyncExternalStore(heardDrafts, () => draftedThreads.get(agentId) ?? NO_DRAFTED);
}

function notifyRemote(agentId: string, thread: string | undefined, words: string): void {
  const listeners =
    thread === undefined ? agentListeners.get(agentId) : replyListeners.get(agentId)?.get(thread);

  if (listeners === undefined) return;

  for (const listener of listeners) listener(words);
}

export function subscribeRemoteAgentDraft(
  agentId: string,
  thread: string | undefined,
  listener: RemoteDraftListener,
): () => void {
  if (thread === undefined) {
    const held = agentListeners.get(agentId) ?? new Set<RemoteDraftListener>();
    held.add(listener);
    agentListeners.set(agentId, held);

    return () => {
      held.delete(listener);

      if (held.size === 0) agentListeners.delete(agentId);
    };
  }

  const byThread = replyListeners.get(agentId) ?? new Map<string, Set<RemoteDraftListener>>();
  const held = byThread.get(thread) ?? new Set<RemoteDraftListener>();
  held.add(listener);
  byThread.set(thread, held);
  replyListeners.set(agentId, byThread);

  return () => {
    held.delete(listener);

    if (held.size === 0) byThread.delete(thread);

    if (byThread.size === 0) replyListeners.delete(agentId);
  };
}

export function applyRemoteDraft(agentId: string, thread: string | undefined, words: string): void {
  const existing = keptDraft(agentId, thread);
  const pictureNames = keptPictures(agentId, thread).map((picture) => picture.file.name);
  const merged = withLocalAttachmentMarkers(words, pictureNames);

  if (existing?.words === merged) return;
  keepDraft(
    agentId,
    thread,
    merged === "" && existing?.laidFor === undefined
      ? undefined
      : { words: merged, laidFor: existing?.laidFor },
  );
  notifyRemote(agentId, thread, merged);
}

export function clearRemoteDraft(agentId: string, thread: string | undefined): void {
  applyRemoteDraft(agentId, thread, "");
}

export function keptDraft(agentId: string, thread: string | undefined): UnsentDraft | undefined {
  return thread === undefined ? unsentWords.get(agentId) : unsentReplies.get(agentId)?.get(thread);
}

export function keepDraft(
  agentId: string,
  thread: string | undefined,
  draft: UnsentDraft | undefined,
): void {
  if (thread === undefined) {
    if (draft === undefined) unsentWords.delete(agentId);
    else unsentWords.set(agentId, draft);

    return;
  }

  const replies = unsentReplies.get(agentId) ?? new Map<string, UnsentDraft>();
  const wasWorded = hasWords(replies.get(thread)?.words);
  const nowWorded = hasWords(draft?.words);

  if (draft === undefined) replies.delete(thread);
  else replies.set(thread, draft);

  if (replies.size === 0) unsentReplies.delete(agentId);
  else unsentReplies.set(agentId, replies);

  if (wasWorded !== nowWorded) draftsChanged();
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
  if (thread === undefined) {
    if (pictures.length === 0) unsentPictures.delete(agentId);
    else unsentPictures.set(agentId, pictures);

    return;
  }

  const held = unsentReplyPictures.get(agentId) ?? new Map<string, readonly HeldPicture[]>();

  if (pictures.length === 0) held.delete(thread);
  else held.set(thread, pictures);

  if (held.size === 0) unsentReplyPictures.delete(agentId);
  else unsentReplyPictures.set(agentId, held);

  draftsChanged();
}

export function followDraftsAccount(signedIn: boolean): void {
  if (wasSignedIn && !signedIn) {
    unsentWords.clear();
    unsentReplies.clear();
    unsentPictures.clear();
    unsentReplyPictures.clear();
    draftsChanged();
  }

  wasSignedIn = signedIn;
}

export function useComposerDraftsSignOut(signedIn: boolean): void {
  useEffect(() => followDraftsAccount(signedIn), [signedIn]);
}
