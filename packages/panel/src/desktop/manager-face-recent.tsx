import {
  type EmojiToneKept,
  type EmojiToneMemory,
  withEmojiTone,
} from "@repo/features/emoji-model";
import type { ManagerFace } from "@repo/features/manager-face";
import { managerFaceSchema } from "@repo/features/manager-face";
import { VIEW_CHOICE_KEY, VIEW_CHOICE_LIST_BOUNDS } from "@repo/features/view-choice-wire";
import { Schema } from "effect";
import type { ComponentProps } from "react";
import {
  ManagerFaceMenuPanel,
  ManagerFacePicker,
  type ManagerFaceRecent,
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

const NO_TONES: readonly EmojiToneKept[] = [];

const NO_EARLIER_TONES: KeptEarlier<never> = [undefined, () => undefined];

function useToneMemory(): EmojiToneMemory {
  const { value, change } = useAccountChoice(
    VIEW_CHOICE_KEY.EMOJI_TONES,
    null,
    NO_TONES,
    useAppStateSlice(selectFixtureStaged) === true,
    NO_EARLIER_TONES,
  );

  return { kept: value, keep: (picked) => change((held) => withEmojiTone(held, picked)) };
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
  props: Omit<ComponentProps<typeof ManagerFaceWell>, "recent" | "toneMemory">,
): React.JSX.Element {
  return (
    <ManagerFaceWell {...props} recent={useRecentManagerFaces()} toneMemory={useToneMemory()} />
  );
}

export function RecentManagerFaceMenuPanel(
  props: Omit<ComponentProps<typeof ManagerFaceMenuPanel>, "recent" | "toneMemory">,
): React.JSX.Element {
  return (
    <ManagerFaceMenuPanel
      {...props}
      recent={useRecentManagerFaces()}
      toneMemory={useToneMemory()}
    />
  );
}

export function RecentManagerFacePicker(
  props: Omit<ComponentProps<typeof ManagerFacePicker>, "recent" | "toneMemory">,
): React.JSX.Element {
  return (
    <ManagerFacePicker {...props} recent={useRecentManagerFaces()} toneMemory={useToneMemory()} />
  );
}
