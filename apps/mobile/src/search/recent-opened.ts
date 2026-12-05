import type { SearchFoundKind } from "@repo/features/search-found-model";
import {
  type RecentOpened,
  recentKeptSchema,
  withOpened,
} from "@repo/features/search-recent-model";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Option, Schema } from "effect";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { Settings } from "react-native";

const RECENT_KEY = "searchRecent";

const decodeKept = Schema.decodeUnknownOption(recentKeptSchema);

const recent = heldValue(
  Option.getOrElse(decodeKept(Settings.get(RECENT_KEY)), (): readonly RecentOpened[] => []),
);

function keep(next: readonly RecentOpened[]): void {
  Settings.set({ [RECENT_KEY]: next });
  recent.set(next);
}

export function forgetRecentOpened(): void {
  if (recent.read().length === 0) return;

  keep([]);
}

export function forgetOpened(kind: SearchFoundKind, ids: readonly string[]): void {
  const kept = recent.read();
  const left = kept.filter((opened) => opened.kind !== kind || !ids.includes(opened.id));

  if (left.length === kept.length) return;

  keep(left);
}

export function useRecentOpened(): readonly RecentOpened[] {
  return useHeldValue(recent);
}

export function useNoteOpened(opened: RecentOpened | undefined): void {
  const kind = opened?.kind;
  const id = opened?.id;
  const workspaceId = opened?.workspaceId;
  const name = opened?.name;

  useFocusEffect(
    useCallback(() => {
      if (kind === undefined || id === undefined || workspaceId === undefined) return;

      const opened: RecentOpened =
        name === undefined ? { kind, id, workspaceId } : { kind, id, workspaceId, name };

      keep(withOpened(recent.read(), opened));
    }, [kind, id, workspaceId, name]),
  );
}

export function useRecentOpenedSignOut(signedIn: boolean): void {
  const wasSignedIn = useRef(signedIn);

  useEffect(() => {
    if (wasSignedIn.current && !signedIn) forgetRecentOpened();

    wasSignedIn.current = signedIn;
  }, [signedIn]);
}
