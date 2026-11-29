/**
 * recent-faces.ts -- the Manager faces the account picked last, which every face picker's Recent offers, kept on the account as the desktop keeps them, so every device offers the same Recent.
 *
 * They are one of the account's view choices
 * (`VIEW_CHOICE_KEY.RECENT_MANAGER_FACES`, read through `../view-choices.ts`),
 * each face as the wire carries it, in the color it was picked in, newest
 * first (`recentFaces`), as the panel's `manager-face-recent.tsx` keeps
 * them. A pick is drawn at once over the host's read.
 */

import type { ManagerFace } from "@repo/features/manager-face";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { recentFaces } from "@repo/ui-native";
import { Option } from "effect";
import { useViewChoice } from "../view-choices.js";

/** What a Recent that did not keep says in the failure notice. */
const RECENT_REFUSED = "Couldn't keep the face among Recent.";

/** No face picked yet, one list for every draw. */
const NO_FACES: readonly ManagerFace[] = [];

/** The faces the account picked last, newest first, and the door that keeps one more among them. */
export interface RecentFaces {
  readonly recent: readonly ManagerFace[];
  readonly keep: (picked: ManagerFace) => void;
}

/** The faces the account picked last, and the door that puts a pick at their head. */
export function useRecentFaces(): RecentFaces {
  const { value, choose } = useViewChoice(
    VIEW_CHOICE_KEY.RECENT_MANAGER_FACES,
    null,
    RECENT_REFUSED,
  );

  const recent = Option.getOrElse(value, () => NO_FACES);

  return { recent, keep: (picked) => choose(recentFaces(recent, picked)) };
}
