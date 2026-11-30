import type { ButtonHTMLAttributes, ReactNode } from "react";
import { SearchIcon } from "../../icons/lucide-glyphs.js";
import { OneLine } from "../one-line/one-line.js";

/**
 * title-search.tsx -- the window's search as it stands in its title bar: a
 * press drawn as a field, its glyph, its words, and the chord that opens it.
 *
 * It opens the search wherever that is laid (the command palette), so it is
 * a button rather than a field: nothing is typed into it. Its words say what
 * it searches, muted as a field's placeholder is, and the chord stands at its
 * end. It takes the width its row gives it, and what a `Tooltip` hands the
 * control it wraps, and no class or style.
 */

/** The press: a compact field's ground and edge, its glyph and words in the muted ink, the chord at its end. */
const TITLE_SEARCH =
  "ui-title-search flex h-control-compact w-full min-w-0 items-center gap-ui-8 rounded-control border border-solid border-border bg-field px-ui-8 [font-family:inherit] text-body text-muted-foreground cursor-press transition-[border-color] duration-(--ui-duration-hover) ease-plain hover:border-border-strong [&_svg]:size-control-icon";

/** What a `Tooltip` hands the control it wraps. */
type SearchHintProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "onPointerEnter" | "onPointerLeave" | "onPointerDown" | "onFocus" | "onBlur" | "aria-describedby"
>;

export type TitleSearchProps = SearchHintProps & {
  /** Its words, which say what it searches. */
  children: ReactNode;
  /** The chord that opens it, drawn at its end. */
  shortcut?: ReactNode;
  onPress: () => void;
};

/** The window's search in its title bar; see the module's head. */
export function TitleSearch({
  children,
  shortcut,
  onPress,
  ...hint
}: TitleSearchProps): React.JSX.Element {
  return (
    <button type="button" className={TITLE_SEARCH} {...hint} onClick={onPress}>
      <SearchIcon aria-hidden="true" />
      <OneLine className="min-w-0 flex-1 text-start">{children}</OneLine>
      {shortcut === undefined ? null : <span className="flex-none">{shortcut}</span>}
    </button>
  );
}
