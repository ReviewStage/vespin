import {
  type RecentOpened,
  recentKeptSchema,
  withOpened,
} from "@repo/features/search-recent-model";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Option, Schema } from "effect";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback } from "react";
import { Settings } from "react-native";
import { useOnSignOut } from "../use-on-sign-out.js";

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

export function useRecentOpened(): readonly RecentOpened[] {
  return useHeldValue(recent);
}

export function useNoteOpened(opened: RecentOpened | undefined): void {
  const kind = opened?.kind;
  const id = opened?.id;
  const workspaceId = opened?.workspaceId;

  useFocusEffect(
    useCallback(() => {
      if (kind === undefined || id === undefined || workspaceId === undefined) return;

      keep(withOpened(recent.read(), { kind, id, workspaceId }));
    }, [kind, id, workspaceId]),
  );
}

export function useRecentOpenedSignOut(signedIn: boolean): void {
  useOnSignOut(signedIn, forgetRecentOpened);
}
