import type { ManagerFace } from "@repo/features/manager-face";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { recentFaces } from "@repo/ui-native";
import { type RecentChoice, useRecentChoice } from "../recent-choice.js";

const RECENT_REFUSED = "Couldn't keep the face among Recent.";

const NO_FACES: readonly ManagerFace[] = [];

export function useRecentFaces(): RecentChoice<typeof VIEW_CHOICE_KEY.RECENT_MANAGER_FACES> {
  return useRecentChoice(
    VIEW_CHOICE_KEY.RECENT_MANAGER_FACES,
    NO_FACES,
    RECENT_REFUSED,
    recentFaces,
  );
}
