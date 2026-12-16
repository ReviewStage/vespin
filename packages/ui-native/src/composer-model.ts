import { ROW_INSET, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";

const FIELD_INSET = SPACE_OFF_GRID.S1_5;

const PILL_FIELD_INSET = ROW_INSET.VERTICAL;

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
  page,
  pill,
  apart,
  leads,
}: {
  readonly page: boolean;
  readonly pill: boolean;
  readonly apart: boolean;
  readonly leads: boolean;
}): ComposerFieldInsets {
  if (page) return { top: 0, bottom: 0, leading: 0, trailing: 0 };

  const inline = pill && !apart;

  return {
    top: pill ? PILL_FIELD_INSET : FIELD_INSET,
    bottom: inline ? PILL_FIELD_INSET : 0,
    leading: leads ? 0 : FIELD_LEADING,
    trailing: inline ? FIELD_TRAILING : FIELD_LEADING,
  };
}
