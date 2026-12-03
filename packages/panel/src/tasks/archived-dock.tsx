import {
  ArchiveIcon,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  Inline,
  LIST_VARIANT,
  List,
  ListRow,
} from "@repo/ui";
import { useState } from "react";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { ARCHIVED_AGENT_WORDS } from "./agent-model.js";

const ARCHIVED_PRESS = { STOP: "stop", UNARCHIVE: "unarchive" } as const;

type ArchivedPress = (typeof ARCHIVED_PRESS)[keyof typeof ARCHIVED_PRESS];

export const ARCHIVED_DOCK_PLACE = {
  DOCK: "dock",
  ROOM: "room",
} as const;

export type ArchivedDockPlace = (typeof ARCHIVED_DOCK_PLACE)[keyof typeof ARCHIVED_DOCK_PLACE];

export function ArchivedDock({
  place,
  onUnarchive,
  stop,
}: {
  place: ArchivedDockPlace;
  onUnarchive: () => Promise<boolean>;
  stop?: (() => Promise<boolean>) | undefined;
}): React.JSX.Element {
  const [out, setOut] = useState<ArchivedPress | undefined>(undefined);

  if (out === ARCHIVED_PRESS.STOP && stop === undefined) setOut(undefined);

  const press = (which: ArchivedPress, run: () => Promise<boolean>) => {
    if (out !== undefined) return;
    setOut(which);
    run().then(
      (took) => {
        if (which !== ARCHIVED_PRESS.STOP || took !== true) setOut(undefined);
      },
      () => setOut(undefined),
    );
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
            <Inline wrap={false}>
              {stop === undefined ? null : (
                <Button
                  size={BUTTON_SIZE.COMPACT}
                  variant={BUTTON_VARIANT.QUIET}
                  disabled={out === ARCHIVED_PRESS.UNARCHIVE}
                  busy={out === ARCHIVED_PRESS.STOP}
                  busyLabel={ARCHIVED_AGENT_WORDS.STOPPING}
                  onClick={() => press(ARCHIVED_PRESS.STOP, stop)}
                >
                  {ARCHIVED_AGENT_WORDS.STOP}
                </Button>
              )}
              <Button
                size={BUTTON_SIZE.COMPACT}
                variant={BUTTON_VARIANT.OUTLINE}
                disabled={out === ARCHIVED_PRESS.STOP}
                busy={out === ARCHIVED_PRESS.UNARCHIVE}
                busyLabel={ARCHIVED_AGENT_WORDS.UNARCHIVING}
                onClick={() => press(ARCHIVED_PRESS.UNARCHIVE, onUnarchive)}
              >
                {ARCHIVED_AGENT_WORDS.UNARCHIVE}
              </Button>
            </Inline>
          }
        />
      </List>
    </div>
  );
}
