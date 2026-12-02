import { ArchiveIcon, BANNER_LOOK, Banner, BUTTON_VARIANT, Button, Text } from "@repo/ui";
import { useState } from "react";
import { COMPOSER_ROOM_CLASS } from "./agent-composer.js";

const ARCHIVED_NOTE_COPY = {
  COMPOSER: "This agent is archived",
  UNARCHIVE: "Unarchive",
  UNARCHIVING: "Unarchiving",
  STOP: "Stop",
  STOPPING: "Stopping",
} as const;

const ARCHIVED_PRESS = { STOP: "stop", UNARCHIVE: "unarchive" } as const;

type ArchivedPress = (typeof ARCHIVED_PRESS)[keyof typeof ARCHIVED_PRESS];

export function ArchivedComposerNote({
  onUnarchive,
  stop,
}: {
  onUnarchive: () => void | Promise<void>;
  stop?: (() => Promise<boolean>) | undefined;
}): React.JSX.Element {
  const [out, setOut] = useState<ArchivedPress | undefined>(undefined);

  if (out === ARCHIVED_PRESS.STOP && stop === undefined) setOut(undefined);

  const press = (which: ArchivedPress, run: () => void | Promise<void> | Promise<boolean>) => {
    if (out !== undefined) return;
    const settles = run();

    if (!(settles instanceof Promise)) return;
    setOut(which);
    settles.then(
      (took) => {
        if (which !== ARCHIVED_PRESS.STOP || took !== true) setOut(undefined);
      },
      () => setOut(undefined),
    );
  };

  return (
    <div className={COMPOSER_ROOM_CLASS}>
      <Banner
        look={BANNER_LOOK.ROW}
        glyph={<ArchiveIcon />}
        actions={
          <>
            {stop === undefined ? null : (
              <Button
                disabled={out === ARCHIVED_PRESS.UNARCHIVE}
                busy={out === ARCHIVED_PRESS.STOP}
                busyLabel={ARCHIVED_NOTE_COPY.STOPPING}
                onClick={() => press(ARCHIVED_PRESS.STOP, stop)}
              >
                {ARCHIVED_NOTE_COPY.STOP}
              </Button>
            )}
            <Button
              variant={BUTTON_VARIANT.PRIMARY}
              disabled={out === ARCHIVED_PRESS.STOP}
              busy={out === ARCHIVED_PRESS.UNARCHIVE}
              busyLabel={ARCHIVED_NOTE_COPY.UNARCHIVING}
              onClick={() => press(ARCHIVED_PRESS.UNARCHIVE, onUnarchive)}
            >
              {ARCHIVED_NOTE_COPY.UNARCHIVE}
            </Button>
          </>
        }
      >
        <Text>{ARCHIVED_NOTE_COPY.COMPOSER}</Text>
      </Banner>
    </div>
  );
}
