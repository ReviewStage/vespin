import type { Href } from "expo-router";
import { useEffect } from "react";

const standing = new Map<string, (to: Href) => void>();

const opening = new Set<string>();

const early = new Map<string, Href>();

let wasSignedIn = false;

function followRefusalsAccount(signedIn: boolean): void {
  if (wasSignedIn && !signedIn) {
    opening.clear();
    early.clear();
  }

  wasSignedIn = signedIn;
}

export function useCommentRefusalsSignOut(signedIn: boolean): void {
  useEffect(() => followRefusalsAccount(signedIn), [signedIn]);
}

export function openingThread(threadId: string): void {
  early.delete(threadId);
  opening.add(threadId);
}

export function standingThread(threadId: string, reopen: (to: Href) => void): () => void {
  standing.set(threadId, reopen);
  opening.delete(threadId);
  const refused = early.get(threadId);

  if (refused !== undefined) {
    early.delete(threadId);
    reopen(refused);
  }

  return () => {
    standing.delete(threadId);
  };
}

export interface DraftContent {
  readonly words: string;
  readonly pictures: readonly unknown[];
}

export function putsBack(newer: DraftContent | undefined): boolean {
  return (newer?.words ?? "").trim() === "" && (newer?.pictures.length ?? 0) === 0;
}

export function sentBack(threadId: string, field: Href): boolean {
  const reopen = standing.get(threadId);

  if (reopen !== undefined) {
    reopen(field);

    return true;
  }

  if (!opening.delete(threadId)) return false;
  early.set(threadId, field);

  return true;
}
