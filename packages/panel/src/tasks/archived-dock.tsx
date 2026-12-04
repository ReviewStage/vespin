import {
  ArchiveIcon,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  LIST_VARIANT,
  List,
  ListRow,
} from "@repo/ui";
import { useRef, useState } from "react";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { ARCHIVED_AGENT_WORDS } from "./agent-model.js";

export const ARCHIVED_DOCK_PLACE = {
  DOCK: "dock",
  ROOM: "room",
} as const;

export type ArchivedDockPlace = (typeof ARCHIVED_DOCK_PLACE)[keyof typeof ARCHIVED_DOCK_PLACE];

export interface SharedUnarchive {
  readonly unarchive: () => Promise<boolean>;
  readonly unarchiveThen: (then: () => void) => void;
  readonly unarchiving: boolean;
}

export function useSharedUnarchive(run: (() => Promise<boolean>) | undefined): SharedUnarchive {
  const pending = useRef<Promise<boolean> | undefined>(undefined);
  const sendWaits = useRef(false);
  const [unarchiving, setUnarchiving] = useState(false);

  const unarchive = () => {
    if (pending.current !== undefined) return pending.current;

    if (run === undefined) return Promise.resolve(true);
    setUnarchiving(true);

    const going = run()
      .catch(() => false)
      .finally(() => {
        pending.current = undefined;
        setUnarchiving(false);
      });

    pending.current = going;

    return going;
  };

  const unarchiveThen = (then: () => void) => {
    if (sendWaits.current) return;
    sendWaits.current = true;
    void unarchive()
      .then((took) => {
        if (took) then();
      })
      .finally(() => {
        sendWaits.current = false;
      });
  };

  return { unarchive, unarchiveThen, unarchiving };
}

export function ArchivedDock({
  place,
  shared,
}: {
  place: ArchivedDockPlace;
  shared: SharedUnarchive;
}): React.JSX.Element {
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
              busy={shared.unarchiving}
              busyLabel={ARCHIVED_AGENT_WORDS.UNARCHIVING}
              onClick={() => void shared.unarchive()}
            >
              {ARCHIVED_AGENT_WORDS.UNARCHIVE}
            </Button>
          }
        />
      </List>
    </div>
  );
}
