// archived-dock.tsx -- PROTOTYPE: an archived agent's notice as a dock bar over its composer, three ways.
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

export const ARCHIVED_LOOK = {
  /** Today: the note inside the box, or a banner in its place. */
  NOW: "now",
  /** A: a dock bar over a box that still takes words; Send unarchives, then sends. */
  SEND_UNARCHIVES: "a",
  /** B: the dock bar stands in the box's place until Unarchive. */
  REPLACES: "b",
  /** C: a dock bar over a box that takes words but holds Send until Unarchive. */
  HELD: "c",
} as const;

export type ArchivedLook = (typeof ARCHIVED_LOOK)[keyof typeof ARCHIVED_LOOK];

export const ARCHIVED_DOCK_WORDS = {
  LABEL: "Archived",
  TITLE: "This agent is archived",
  SEND_UNARCHIVES: "Sending a message unarchives it",
  UNARCHIVE_TO_REPLY: "Unarchive it to send a message",
  UNARCHIVE: "Unarchive",
  UNARCHIVING: "Unarchiving",
  STOP: "Stop",
  SEND: "Unarchive and send",
  HELD_PLACEHOLDER: "Unarchive to reply",
} as const;

const LOOKS: ReadonlySet<string> = new Set(Object.values(ARCHIVED_LOOK));

export function archivedLook(): ArchivedLook {
  const asked = globalThis.sessionStorage?.getItem("archivedLook") ?? null;

  return asked !== null && LOOKS.has(asked) ? (asked as ArchivedLook) : ARCHIVED_LOOK.NOW;
}

export function ArchivedDock({
  look,
  onUnarchive,
  stop,
  flush = false,
}: {
  look: ArchivedLook;
  flush?: boolean;
  onUnarchive: () => void | Promise<void>;
  stop?: (() => Promise<boolean>) | undefined;
}): React.JSX.Element {
  const [unarchiving, setUnarchiving] = useState(false);

  const unarchive = () => {
    const settles = onUnarchive();

    if (!(settles instanceof Promise)) return;
    setUnarchiving(true);
    void settles.finally(() => setUnarchiving(false));
  };

  const description =
    look === ARCHIVED_LOOK.SEND_UNARCHIVES
      ? ARCHIVED_DOCK_WORDS.SEND_UNARCHIVES
      : look === ARCHIVED_LOOK.HELD
        ? ARCHIVED_DOCK_WORDS.UNARCHIVE_TO_REPLY
        : undefined;

  return (
    <div
      className={
        flush ? "agent-archived-dock pb-row-inset" : `agent-archived-dock ${COMPOSER_DOCK_CLASS}`
      }
    >
      <List label={ARCHIVED_DOCK_WORDS.LABEL} variant={LIST_VARIANT.CARD} fingerTall>
        <ListRow
          leading={<ArchiveIcon aria-hidden="true" />}
          title={ARCHIVED_DOCK_WORDS.TITLE}
          description={description}
          actions={
            <Inline wrap={false}>
              {stop === undefined ? null : (
                <Button
                  size={BUTTON_SIZE.COMPACT}
                  variant={BUTTON_VARIANT.QUIET}
                  onClick={() => void stop()}
                >
                  {ARCHIVED_DOCK_WORDS.STOP}
                </Button>
              )}
              <Button
                size={BUTTON_SIZE.COMPACT}
                variant={BUTTON_VARIANT.OUTLINE}
                busy={unarchiving}
                busyLabel={ARCHIVED_DOCK_WORDS.UNARCHIVING}
                onClick={unarchive}
              >
                {ARCHIVED_DOCK_WORDS.UNARCHIVE}
              </Button>
            </Inline>
          }
        />
      </List>
    </div>
  );
}
