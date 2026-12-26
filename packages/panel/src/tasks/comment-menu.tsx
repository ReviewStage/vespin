import { BUTTON_SIZE, MoreButton, moreLabel, useMenu } from "@repo/ui";
import { type ReactNode, useEffect } from "react";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";

const THING = "Comment";

export function CommentMenu({
  groups,
  onOpenChange,
}: {
  groups: readonly MenuAction[][];
  onOpenChange?: ((open: boolean) => void) | undefined;
}): React.JSX.Element | null {
  const menu = useMenu(true);
  const trigger = menu.trigger();
  const open = menu.open !== undefined;
  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  if (groups.length === 0) return null;

  return (
    <>
      <MoreButton thing={THING} size={BUTTON_SIZE.COMPACT} {...trigger} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(THING)}
          menu={menu.drawn}
          groups={groups}
          onClose={menu.close}
        />
      )}
    </>
  );
}

export function CommentTools({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className="comment-tools items-center">{children}</span>;
}
