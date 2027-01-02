import { ROW_INSET, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";

const FIELD_INSET = SPACE_OFF_GRID.S1_5;

const PILL_FIELD_INSET = ROW_INSET.VERTICAL;

const APART_FIELD_TOP = SPACE_OFF_GRID.S3_5;

const FIELD_LEADING = SPACE.S3;

const FIELD_TRAILING = SPACE.S1;

export function pillStandsApart({
  pill,
  oneLine,
  focused,
  words,
}: {
  readonly pill: boolean;
  readonly oneLine: boolean;
  readonly focused: boolean;
  readonly words: string;
}): boolean {
  return pill && !oneLine && (focused || words !== "");
}

export interface ComposerFieldInsets {
  readonly top: number;
  readonly bottom: number;
  readonly leading: number;
  readonly trailing: number;
}

export function composerFieldInsets({
  pill,
  apart,
  leads,
}: {
  readonly pill: boolean;
  readonly apart: boolean;
  readonly leads: boolean;
}): ComposerFieldInsets {
  const inline = pill && !apart;
  const pillTop = apart ? APART_FIELD_TOP : PILL_FIELD_INSET;

  return {
    top: pill ? pillTop : FIELD_INSET,
    bottom: inline ? PILL_FIELD_INSET : 0,
    leading: leads ? 0 : FIELD_LEADING,
    trailing: inline ? FIELD_TRAILING : FIELD_LEADING,
  };
}

export function wordsHandedBack(words: string, typed: string): string {
  return typed.trim() === "" ? words : `${words}\n${typed}`;
}

interface HeldDraft<Picture> {
  readonly words: string;
  readonly pictures: readonly Picture[];
}

export function stashHandBack<Picture>(
  open: {
    readonly editing: HeldDraft<Picture> | undefined;
    readonly rewriting: HeldDraft<Picture> | undefined;
  },
  sent: HeldDraft<Picture>,
): (<Stash extends HeldDraft<Picture>>(stash: Stash | undefined) => Stash | undefined) | undefined {
  if (open.editing === undefined && open.rewriting === undefined) return undefined;

  return (stash) =>
    stash === undefined
      ? stash
      : {
          ...stash,
          words: wordsHandedBack(sent.words, stash.words),
          pictures: [...sent.pictures, ...stash.pictures],
        };
}
