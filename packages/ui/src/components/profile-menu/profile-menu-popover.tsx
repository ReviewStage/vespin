import { Popover, PopoverContent } from "../../shadcn/popover.js";
import type { DrawnMenu } from "../menu/menu.js";
import { ProfileMenu, type ProfileMenuProps } from "./profile-menu.js";

export function ProfileMenuPopover({
  menu,
  items,
  onClose,
  ...profile
}: Omit<ProfileMenuProps, "id"> & {
  menu: DrawnMenu;
  onClose: (returnFocus: boolean) => void;
}): React.JSX.Element {
  const { id, leaving, opener, ref } = menu;

  return (
    <Popover
      open={!leaving}
      onOpenChange={(open, details) => {
        const target = details.event.target;

        if (open || (target instanceof Node && opener.contains(target))) return;
        onClose(false);
      }}
    >
      <PopoverContent
        ref={ref}
        render={<div />}
        className="ui-pm-popover overflow-y-auto data-[leaving=true]:pointer-events-none data-[leaving=true]:animate-menu-leave"
        anchor={opener}
        side="top"
        aria-label="Account"
        data-leaving={leaving ? "true" : undefined}
        inert={leaving}
        finalFocus={false}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
        }}
      >
        <ProfileMenu
          {...profile}
          id={id}
          items={items.map((item) => ({
            ...item,
            onSelect: () => {
              onClose(true);
              item.onSelect();
            },
          }))}
        />
      </PopoverContent>
    </Popover>
  );
}
