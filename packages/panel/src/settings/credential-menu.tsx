import { MoreButton, moreLabel, useMenu } from "@repo/ui";
import { ActionMenu, type MenuEntry } from "../desktop/action-menu.js";

export function CredentialMenu({
  thing,
  groups,
  door,
}: {
  thing: string;
  groups: readonly (readonly MenuEntry[])[];
  door: React.RefObject<HTMLButtonElement | null>;
}): React.JSX.Element {
  const menu = useMenu(true);

  return (
    <>
      <MoreButton ref={door} thing={thing} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(thing)}
          subject={{ name: moreLabel(thing) }}
          menu={menu.drawn}
          groups={groups}
          onClose={menu.close}
        />
      )}
    </>
  );
}
