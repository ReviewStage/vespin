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

let wasSignedIn = false;

const draftListeners = new Set<() => void>();

const NO_DRAFTED: ReadonlySet<string> = new Set();

let draftedThreads = new Map<string, ReadonlySet<string>>();

function threadsHeld(agentId: string): ReadonlySet<string> {
  const worded = [...(unsentReplies.get(agentId)?.entries() ?? [])].flatMap(([thread, draft]) =>
    draft.words.trim() === "" ? [] : [thread],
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

  if (draft === undefined) replies.delete(thread);
  else replies.set(thread, draft);

  if (replies.size === 0) unsentReplies.delete(agentId);
  else unsentReplies.set(agentId, replies);

  draftsChanged();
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
