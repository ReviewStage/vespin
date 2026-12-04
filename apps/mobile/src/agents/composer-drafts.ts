import { useEffect, useRef, useSyncExternalStore } from "react";
import type { HeldPicture } from "../use-attached-pictures.js";

export interface UnsentDraft {
  readonly words: string;
  readonly laidFor: string | undefined;
}

const unsentWords = new Map<string, UnsentDraft>();

const unsentReplies = new Map<string, Map<string, UnsentDraft>>();

const unsentReplyPictures = new Map<string, Map<string, readonly HeldPicture[]>>();

const laidCounts = new Map<string, number>();

const laidFocus = new Set<string>();

const layHearers = new Set<() => void>();

let wasSignedIn = false;

function hearLays(hear: () => void): () => void {
  layHearers.add(hear);

  return () => layHearers.delete(hear);
}

function laidCountOf(agentId: string): number {
  return laidCounts.get(agentId) ?? 0;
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
}

export function layDraft(agentId: string, laid: (written: string) => string): void {
  const was = keptDraft(agentId, undefined);
  keepDraft(agentId, undefined, { words: laid(was?.words ?? ""), laidFor: was?.laidFor });
  laidCounts.set(agentId, laidCountOf(agentId) + 1);
  laidFocus.add(agentId);

  for (const hear of layHearers) hear();
}

export interface LaidDraftTake {
  readonly words: (words: string) => void;
  readonly focus: () => void;
}

export function useLaidDraft(
  agentId: string,
  hears: boolean,
  focused: boolean,
  take: LaidDraftTake,
): void {
  const now = () => laidCountOf(agentId);
  const laid = useSyncExternalStore(hearLays, now, now);
  const seen = useRef(laid);
  const { words, focus } = take;

  useEffect(() => {
    if (!hears) return;

    if (seen.current !== laid) {
      seen.current = laid;
      words(keptDraft(agentId, undefined)?.words ?? "");
    }

    if (focused && laidFocus.delete(agentId)) focus();
  }, [agentId, hears, focused, laid, words, focus]);
}

export function keptThreadPictures(agentId: string, thread: string): readonly HeldPicture[] {
  return unsentReplyPictures.get(agentId)?.get(thread) ?? [];
}

export function keepThreadPictures(
  agentId: string,
  thread: string,
  pictures: readonly HeldPicture[],
): void {
  const held = unsentReplyPictures.get(agentId) ?? new Map<string, readonly HeldPicture[]>();

  if (pictures.length === 0) held.delete(thread);
  else held.set(thread, pictures);

  if (held.size === 0) unsentReplyPictures.delete(agentId);
  else unsentReplyPictures.set(agentId, held);
}

export function followDraftsAccount(signedIn: boolean): void {
  if (wasSignedIn && !signedIn) {
    unsentWords.clear();
    unsentReplies.clear();
    unsentReplyPictures.clear();
    laidFocus.clear();
  }

  wasSignedIn = signedIn;
}

export function useComposerDraftsSignOut(signedIn: boolean): void {
  useEffect(() => followDraftsAccount(signedIn), [signedIn]);
}
