import type { ButtonHTMLAttributes, ReactNode } from "react";
import { SearchIcon } from "../../icons/lucide-glyphs.js";
import { OneLine } from "../one-line/one-line.js";

const TITLE_SEARCH =
  "ui-title-search flex h-control-compact w-full min-w-0 items-center gap-ui-8 rounded-control border border-solid border-border bg-field px-ui-8 [font-family:inherit] text-body text-muted-foreground cursor-press transition-[border-color] duration-(--ui-duration-hover) ease-plain hover:border-border-strong [&_svg]:size-control-icon";

type SearchHintProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "onPointerEnter" | "onPointerLeave" | "onPointerDown" | "onFocus" | "onBlur" | "aria-describedby"
>;

export type TitleSearchProps = SearchHintProps & {
  children: ReactNode;
  shortcut?: ReactNode;
  onPress: () => void;
};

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
