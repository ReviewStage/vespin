import {
  ArchiveIcon,
  BUTTON_SIZE,
  GAP,
  Inline,
  Menu,
  type MenuEntry,
  MoreButton,
  MoreRoomButton,
  PageToolbar,
  PencilIcon,
  Text,
  TrashIcon,
  useMenu,
} from "@repo/ui";
import { useId, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ignore = (): void => undefined;

const AUTOMATION_ACTIONS: readonly (readonly MenuEntry[])[] = [
  [
    { label: "Rename", icon: <PencilIcon />, onSelect: ignore },
    { label: "Archive", icon: <ArchiveIcon />, onSelect: ignore },
  ],
  [{ label: "Delete", icon: <TrashIcon />, danger: true, onSelect: ignore }],
];

function AutomationHeader(): React.JSX.Element {
  const menu = useMenu(true);

  return (
    <>
      <PageToolbar actions={<MoreButton thing="Automation" {...menu.trigger()} />} />
      {menu.drawn && (
        <Menu
          label="Automation actions"
          menu={menu.drawn}
          groups={AUTOMATION_ACTIONS}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function MoreRoom(): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const id = useId();

  return (
    <Inline gap={GAP.CONTROL}>
      <MoreRoomButton expanded={expanded} onExpandedChange={setExpanded} controls={id} />
      <Text id={id}>{expanded ? "Expanded" : "Collapsed"}</Text>
    </Inline>
  );
}

function MoreButtons(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="more-button-header" title="A header's ⋯ and its menu">
        <AutomationHeader />
      </CatalogSection>
      <CatalogSection id="more-button-sizes" title="Compact, and unavailable">
        <Inline gap={GAP.CONTROL}>
          <MoreButton thing="Repository" size={BUTTON_SIZE.COMPACT} />
          <MoreButton thing="Task" disabled />
        </Inline>
      </CatalogSection>
      <CatalogSection id="more-room-button" title="A field's room">
        <MoreRoom />
      </CatalogSection>
    </>
  );
}

export const MORE_BUTTONS_EXAMPLE: Example = {
  id: "more-buttons",
  title: "More buttons",
  Render: MoreButtons,
};
