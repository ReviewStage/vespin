import { Predicate } from "effect";
import type { ReactNode } from "react";
import { ChevronDownIcon } from "../../icons/lucide-glyphs.js";
import { OneLine } from "../one-line/one-line.js";
import { wholeWordsHint } from "../tooltip/hint.js";

export const CODE_CARD_TITLE = {
  NAME: "name",
  WORDS: "words",
} as const;

export type CodeCardTitle = (typeof CODE_CARD_TITLE)[keyof typeof CODE_CARD_TITLE];

export interface CodeCardTitlePicker {
  label: string;
  open: boolean;
  menuId: string;
  onPress: () => void;
  menu: ReactNode;
}

const TITLE_CLASS = {
  [CODE_CARD_TITLE.NAME]:
    "ui-code-card-title flex min-w-0 items-center font-mono font-label text-foreground",
  [CODE_CARD_TITLE.WORDS]:
    "ui-code-card-title flex min-w-0 items-center font-label text-foreground",
} as const satisfies Record<CodeCardTitle, string>;

const GLYPH = "ui-code-card-glyph mr-icon-gap inline-flex flex-none [&>svg]:size-icon-16";

const PICKER =
  "ui-code-card-picker group/picker flex min-w-0 items-center m-0 p-0 [border:0] rounded-ui-6 bg-transparent text-inherit [font:inherit] cursor-press transition-colors duration-(--ui-duration-hover) ease-plain hover:text-foreground focus-visible:text-foreground aria-expanded:text-foreground";

const PICKER_CHEVRON =
  "ui-code-card-picker-chevron ms-0.5 inline-flex flex-none opacity-0 transition-opacity duration-(--ui-duration-hover) ease-plain group-hover/picker:opacity-100 group-focus-visible/picker:opacity-100 group-aria-expanded/picker:opacity-100 [&>svg]:size-caption-glyph";

function TitleWords({ glyph, title }: { glyph: ReactNode; title: ReactNode }): ReactNode {
  return (
    <>
      {glyph === undefined ? null : <span className={GLYPH}>{glyph}</span>}
      {Predicate.isString(title) ? <OneLine hint={wholeWordsHint(title)}>{title}</OneLine> : title}
    </>
  );
}

export function BlockCardHeader({
  glyph,
  title,
  titleIs = CODE_CARD_TITLE.NAME,
  picker,
  actions,
}: {
  glyph?: ReactNode;
  title: ReactNode;
  titleIs?: CodeCardTitle;
  picker?: CodeCardTitlePicker | undefined;
  actions: ReactNode;
}): React.JSX.Element {
  return (
    <figcaption className="ui-code-card-header flex min-w-0 items-center justify-between gap-control-gap border-b border-border pl-list-inset text-caption text-muted-foreground">
      <span className={TITLE_CLASS[titleIs]} data-title={titleIs}>
        {picker === undefined ? (
          <TitleWords glyph={glyph} title={title} />
        ) : (
          <span className="relative flex min-w-0 items-center">
            <button
              type="button"
              className={PICKER}
              aria-label={picker.label}
              aria-haspopup="dialog"
              aria-expanded={picker.open}
              aria-controls={picker.open ? picker.menuId : undefined}
              onClick={picker.onPress}
            >
              <TitleWords glyph={glyph} title={title} />
              <span className={PICKER_CHEVRON} aria-hidden="true">
                <ChevronDownIcon />
              </span>
            </button>
            {picker.menu}
          </span>
        )}
      </span>
      <span className="ui-code-card-actions ml-auto flex flex-none">{actions}</span>
    </figcaption>
  );
}
