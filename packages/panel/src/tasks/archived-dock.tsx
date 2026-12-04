import {
  ArchiveIcon,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  LIST_VARIANT,
  List,
  ListRow,
} from "@repo/ui";
import { useState } from "react";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { ARCHIVED_AGENT_WORDS } from "./agent-model.js";

export const ARCHIVED_DOCK_PLACE = {
  DOCK: "dock",
  ROOM: "room",
} as const;

export type ArchivedDockPlace = (typeof ARCHIVED_DOCK_PLACE)[keyof typeof ARCHIVED_DOCK_PLACE];

export function ArchivedDock({
  place,
  onUnarchive,
}: {
  place: ArchivedDockPlace;
  onUnarchive: () => Promise<boolean>;
}): React.JSX.Element {
  const [unarchiving, setUnarchiving] = useState(false);

  const unarchive = () => {
    if (unarchiving) return;
    setUnarchiving(true);
    void onUnarchive().finally(() => setUnarchiving(false));
  };

  return (
    <div
      className={
        place === ARCHIVED_DOCK_PLACE.DOCK
          ? `agent-archived-dock ${COMPOSER_DOCK_CLASS}`
          : undefined
      }
    >
      <List label={ARCHIVED_AGENT_WORDS.NOTE} variant={LIST_VARIANT.CARD} fingerTall>
        <ListRow
          leading={<ArchiveIcon aria-hidden="true" />}
          title={ARCHIVED_AGENT_WORDS.NOTE}
          actions={
            <Button
              size={BUTTON_SIZE.COMPACT}
              variant={BUTTON_VARIANT.OUTLINE}
              busy={unarchiving}
              busyLabel={ARCHIVED_AGENT_WORDS.UNARCHIVING}
              onClick={unarchive}
            >
              {ARCHIVED_AGENT_WORDS.UNARCHIVE}
            </Button>
          }
        />
      </List>
    </div>
  );
}
