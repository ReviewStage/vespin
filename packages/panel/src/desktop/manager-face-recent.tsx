import { EMOJI_SKIN_TONE } from "@repo/features/emoji-model";
import type { ManagerFace } from "@repo/features/manager-face";
import { managerFaceSchema } from "@repo/features/manager-face";
import { VIEW_CHOICE_KEY, VIEW_CHOICE_LIST_BOUNDS } from "@repo/features/view-choice-wire";
import { Schema } from "effect";
import type { ComponentProps } from "react";
import {
  ManagerFaceMenuPanel,
  ManagerFacePicker,
  type ManagerFaceRecent,
  type ManagerFaceSkinTone,
  ManagerFaceWell,
  recentFaces,
} from "../manager-face/manager-face-picker.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKeptLeaving } from "../use-kept.js";
import { type KeptEarlier, useAccountChoice } from "../view-choices.js";

const KEPT_RECENT = keptKey(
  "app.recentManagerFaces",
  Schema.fromJsonString(Schema.Array(managerFaceSchema)),
);

const NO_RECENT: readonly ManagerFace[] = [];

const NO_EARLIER_TONE: KeptEarlier<never> = [undefined, () => undefined];

function useSkinTone(): ManagerFaceSkinTone {
  return useAccountChoice(
    VIEW_CHOICE_KEY.EMOJI_SKIN_TONE,
    null,
    EMOJI_SKIN_TONE.DEFAULT,
    useAppStateSlice(selectFixtureStaged) === true,
    NO_EARLIER_TONE,
  );
}

function useRecentManagerFaces(): ManagerFaceRecent {
  const [left, forgetLeft] = useKeptLeaving(KEPT_RECENT);

  const { value, change } = useAccountChoice(
    VIEW_CHOICE_KEY.RECENT_MANAGER_FACES,
    null,
    NO_RECENT,
    useAppStateSlice(selectFixtureStaged) === true,
    [left?.slice(0, VIEW_CHOICE_LIST_BOUNDS.RECENT), forgetLeft],
  );

  return {
    read: () => value,
    write: (faces) => {
      const [picked] = faces;

      if (picked === undefined) return;
      change((held) => recentFaces(held, picked).slice(0, VIEW_CHOICE_LIST_BOUNDS.RECENT));
    },
  };
}

export function RecentManagerFaceWell(
  props: Omit<ComponentProps<typeof ManagerFaceWell>, "recent" | "skinTone">,
): React.JSX.Element {
  return <ManagerFaceWell {...props} recent={useRecentManagerFaces()} skinTone={useSkinTone()} />;
}

export function RecentManagerFaceMenuPanel(
  props: Omit<ComponentProps<typeof ManagerFaceMenuPanel>, "recent" | "skinTone">,
): React.JSX.Element {
  return (
    <ManagerFaceMenuPanel {...props} recent={useRecentManagerFaces()} skinTone={useSkinTone()} />
  );
}

export function RecentManagerFacePicker(
  props: Omit<ComponentProps<typeof ManagerFacePicker>, "recent" | "skinTone">,
): React.JSX.Element {
  return <ManagerFacePicker {...props} recent={useRecentManagerFaces()} skinTone={useSkinTone()} />;
}
