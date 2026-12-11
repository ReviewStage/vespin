import { NAV_CURRENT, NavItem } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useListedDraftCount } from "../composer-drafts.js";
import { DRAFTS_AND_SENT_WORDS } from "../history-titles.js";

const DRAFTS_NOUN = "drafts";

export function SidebarDraftsRow({
  current,
  disabled,
  onOpen,
}: {
  current: boolean;
  disabled: boolean;
  onOpen: () => void;
}): React.JSX.Element {
  const drafts = useListedDraftCount();

  return (
    <NavItem
      icon={<GLYPH.DRAFTS_AND_SENT />}
      current={current ? NAV_CURRENT.PAGE : undefined}
      count={{ value: drafts, noun: DRAFTS_NOUN }}
      disabled={disabled}
      onClick={onOpen}
    >
      {DRAFTS_AND_SENT_WORDS}
    </NavItem>
  );
}
