import { NAV_CURRENT, NavItem } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { DRAFTS_AND_SENT_WORDS } from "../history-titles.js";
import { useWorkspaceDrafts } from "./workspace-drafts.js";

const DRAFTS_NOUN = "drafts";

export function SidebarDraftsRow({
  workspaceId,
  current,
  disabled,
  onOpen,
}: {
  workspaceId: string | undefined;
  current: boolean;
  disabled: boolean;
  onOpen: () => void;
}): React.JSX.Element {
  const drafts = useWorkspaceDrafts(workspaceId).length;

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
