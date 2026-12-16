import type { MessageAttachment } from "@repo/features/agent-wire";
import { ComposerDraftsButton, riseAboveEnd, useMenu } from "@repo/ui";
import type { ReactNode } from "react";
import {
  type AgentDraftPlace,
  type Draft,
  type KeptDraft,
  type SavedPlace,
  useSavedDrafts,
} from "../composer-drafts.js";
import { ActionMenu, type MenuEntry } from "../desktop/action-menu.js";

const SAVED_DRAFTS_WORDS = {
  MENU: "Drafts",
  HEADING: "Drafts in this chat",
  SAVE: "Save as draft",
  UNTITLED: "Draft",
} as const;

function draftsCountWords(count: number): string {
  return count === 1 ? "1 draft in this chat" : `${count} drafts in this chat`;
}

function firstNameOf(files: readonly MessageAttachment[]): string | undefined {
  return files[0]?.name;
}

const LINE_CHARS = 36;

function draftLine(draft: Pick<Draft, "text" | "attachments">): string {
  const line = draft.text
    .split("\n")
    .map((each) => each.trim())
    .find((each) => each !== "");

  const whole = line ?? firstNameOf(draft.attachments) ?? SAVED_DRAFTS_WORDS.UNTITLED;

  return whole.length <= LINE_CHARS ? whole : `${whole.slice(0, LINE_CHARS).trimEnd()}…`;
}

function savedRow(
  kept: KeptDraft<SavedPlace>,
  held: boolean,
  pick: (place: SavedPlace) => void,
): MenuEntry {
  return {
    key: kept.place.savedId,
    label: draftLine(kept),
    replayPrivate: true,
    disabled: held,
    onSelect: () => {
      if (!held) pick(kept.place);
    },
  };
}

export interface SavedDraftsButton {
  readonly button: ReactNode;
  readonly drawn: ReactNode;
}

export function useSavedDraftsButton(
  place: AgentDraftPlace | undefined,
  boxNow: () => Pick<Draft, "text" | "attachments">,
  held: boolean,
): SavedDraftsButton {
  const drafts = useSavedDrafts(place);
  const menu = useMenu(place !== undefined);

  if (place === undefined) return { button: null, drawn: null };
  const count = drafts.saved.length + (drafts.boxHolds ? 1 : 0);

  const listed: readonly MenuEntry[] = [
    ...(drafts.boxHolds
      ? [
          {
            key: "box",
            label: draftLine(boxNow()),
            replayPrivate: true,
            checked: true,
            onSelect: () => undefined,
          },
        ]
      : []),
    ...drafts.saved.map((kept) =>
      savedRow(kept, held || drafts.boxArriving || drafts.arriving(kept.place), drafts.pick),
    ),
  ];

  const saving: readonly MenuEntry[] = [
    {
      label: SAVED_DRAFTS_WORDS.SAVE,
      disabled: held || drafts.boxArriving || !drafts.boxHolds,
      onSelect: () => {
        if (!held && !drafts.boxArriving) drafts.save();
      },
    },
  ];

  return {
    button: (
      <ComposerDraftsButton
        drafts={{
          label: SAVED_DRAFTS_WORDS.MENU,
          ...menu.trigger(riseAboveEnd),
          count:
            drafts.saved.length === 0
              ? undefined
              : { shown: count, words: draftsCountWords(count) },
        }}
      />
    ),
    drawn:
      menu.drawn === undefined ? null : (
        <ActionMenu
          replayUnmasked
          label={SAVED_DRAFTS_WORDS.MENU}
          heading={listed.length === 0 ? undefined : SAVED_DRAFTS_WORDS.HEADING}
          menu={menu.drawn}
          groups={listed.length === 0 ? [saving] : [listed, saving]}
          onClose={menu.close}
        />
      ),
  };
}
