import type { TaskSectionIconColor } from "@repo/features/task-section-wire";
import type { ReactElement, ReactNode } from "react";
import type { Glyph } from "./glyph.js";
import type { LongPressGroup, MenuGroup } from "./row-menu-model.js";
import type { LeadColumn } from "./tokens/space.js";
import type { SwitcherWorkspace } from "./workspace-tile.js";

export const SECTION_LOOK = {
  CAPTION: "caption",
  GROUP: "group",
  HOME: "home",
} as const;

export type SectionLook = (typeof SECTION_LOOK)[keyof typeof SECTION_LOOK];

export const FOOTER_TONE = {
  NOTE: "note",
  FAILURE: "failure",
  DANGER: "danger",
  READ_FAILED: "read-failed",
} as const;

export type FooterTone = (typeof FOOTER_TONE)[keyof typeof FOOTER_TONE];

export type FooterLink = {
  readonly label: string;
  readonly address: string;
};

export function footerToneOf(refusal: string | undefined): FooterTone {
  return refusal === undefined ? FOOTER_TONE.NOTE : FOOTER_TONE.FAILURE;
}

export type SectionOwner =
  | { readonly workspace: SwitcherWorkspace }
  | {
      readonly person: {
        readonly name: string;
        readonly picture?: string | undefined;
      };
    };

export type ListSectionProps = {
  readonly title?: string | undefined;
  readonly count?: number | undefined;
  readonly glyph?: Glyph | undefined;
  readonly glyphColor?: TaskSectionIconColor | undefined;
  readonly emoji?: string | undefined;
  readonly owner?: SectionOwner | undefined;
  readonly leadColumn?: LeadColumn | undefined;
  readonly look?: SectionLook | undefined;
  readonly foldable?: boolean | undefined;
  readonly folded?: boolean | undefined;
  readonly onFold?: ((folded: boolean) => void) | undefined;
  readonly footer?: string | undefined;
  readonly footerTone?: FooterTone | undefined;
  readonly footerLink?: FooterLink | undefined;
  readonly footerAct?: SectionWordsAct | undefined;
  readonly onDropLink?: ((url: string) => void) | undefined;
  readonly progress?: SectionProgress | undefined;
  readonly add?: SectionAdd | undefined;
  readonly options?: SectionOptions | undefined;
  readonly more?: SectionWordsAct | undefined;
  readonly act?: SectionWordsAct | undefined;
  readonly menu?: readonly LongPressGroup[] | undefined;
  readonly children: ReactNode;
};

export function sectionFolds(
  { foldable = false, title, footer }: Pick<ListSectionProps, "foldable" | "title" | "footer">,
  sidebar: boolean,
): boolean {
  return foldable || (sidebar && title !== undefined && footer === undefined);
}

export type SectionWordsAct = {
  readonly label: string;
  readonly heard: string;
  readonly onPress: () => void;
};

export type SectionProgress = {
  readonly done: number;
  readonly total: number;
  readonly heard: string;
};

type SectionAct = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly onPress: () => void;
};

export type SectionAdd = {
  readonly label: string;
  readonly acts: readonly SectionAct[];
};

export type SectionOptions = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly groups: readonly MenuGroup[];
};

export type RowForEachProps<Item> = {
  readonly data: readonly Item[];
  readonly keyOf: (item: Item) => string;
  readonly children: (item: Item) => ReactElement;
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
};

export interface SectionFold {
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
}
