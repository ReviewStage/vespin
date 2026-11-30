/**
 * recent-faces.ts -- the Manager faces the account picked last, which every face picker's Recent offers, kept on the account as the desktop keeps them, so every device offers the same Recent.
 *
 * They are one of the account's view choices
 * (`VIEW_CHOICE_KEY.RECENT_MANAGER_FACES`, read through `../recent-choice.ts`),
 * each face as the wire carries it, in the color it was picked in, newest
 * first (`recentFaces`), as the panel's `manager-face-recent.tsx` keeps
 * them.
 */

import type { ManagerFace } from "@repo/features/manager-face";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { recentFaces } from "@repo/ui-native";
import { type RecentChoice, useRecentChoice } from "../recent-choice.js";

/** What a Recent that did not keep says in the failure notice. */
const RECENT_REFUSED = "Couldn't keep the face among Recent.";

/** No face picked yet, one list for every draw. */
const NO_FACES: readonly ManagerFace[] = [];

/** The faces the account picked last, newest first, and the door that keeps one more among them. */
export function useRecentFaces(): RecentChoice<typeof VIEW_CHOICE_KEY.RECENT_MANAGER_FACES> {
  return useRecentChoice(
    VIEW_CHOICE_KEY.RECENT_MANAGER_FACES,
    NO_FACES,
    RECENT_REFUSED,
    recentFaces,
  );
}
