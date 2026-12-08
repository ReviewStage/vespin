import { RESOLVE } from "@repo/features/inbox-ask-words";
import { type InboxAnyHolder, type InboxListed, isUnread } from "@repo/features/inbox-list-model";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { markedNote } from "@repo/features/inbox-write-words";
import { LATER_WORDS } from "@repo/features/later-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { MailIcon, type SelectionGlyphAct, STATUS_TONE } from "@repo/ui";
import { GLYPH, MailOpenIcon } from "@repo/ui/icons";
import { useRef } from "react";
import { firstNotKept, type Kept } from "../act.js";
import { COMMAND_PLACE, commandWords, PANEL_COMMAND } from "../command-items.js";
import { useToast } from "../toast.js";
import type { InboxResolver } from "./inbox-close.js";
import { laterManyGroups } from "./inbox-remind.js";
import { useInboxPresses } from "./inbox-writes.js";
import type { ItemLaters, LaterThread } from "./message-later.js";
import type { MarkSaying } from "./use-inbox-read-marks.js";

export type InboxListMark = (
  listed: InboxListed<InboxAnyHolder>,
  unread: boolean,
  saying?: MarkSaying,
) => Promise<Kept>;

export interface InboxSelection {
  readonly acts: readonly SelectionGlyphAct[];
}

export function useInboxSelection({
  listed,
  onClear,
  onMark,
  onClose,
  laters,
  onPick,
}: {
  listed: readonly InboxListed<InboxAnyHolder>[];
  onClear: () => void;
  onMark?: InboxListMark | undefined;
  onClose?: InboxResolver | undefined;
  laters?: ItemLaters | undefined;
  onPick?: ((items: readonly LaterThread[], onAt: (at: number) => void) => void) | undefined;
}): InboxSelection {
  const toast = useToast();
  const chosenNow = useRef(listed);
  chosenNow.current = listed;
  const open = listed.filter(({ item }) => item.status === INBOX_STATUS.OPEN);

  const { mark: pressMark } = useInboxPresses();

  const markAll = (marking: readonly InboxListed<InboxAnyHolder>[], unread: boolean) => {
    if (onMark === undefined || marking.length === 0) return;

    const pressed = pressMark(
      marking.map(({ item }) => item),
      unread,
    );

    void Promise.all(marking.map((entry) => onMark(entry, unread, { quiet: true }))).then(
      (taken) => {
        const landed = marking.filter((_, at) => taken[at]?.kept === true);
        const note = markedNote(unread, landed.length, marking.length - landed.length);

        if (landed.length > 0) {
          const kept = new Set(landed.map(({ item }) => item.id));
          const said = pressed.keep(note, (id) => kept.has(id));

          if (said !== undefined)
            toast({ ...said, glyph: unread ? MailIcon : () => <MailOpenIcon /> });

          return;
        }

        toast({
          replayUnmasked: true,
          words: note,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.INBOX_MARK, cause: firstNotKept(taken)?.cause },
        });
      },
    );
  };

  const unread = listed.filter(({ item }) => isUnread(item));
  const read = listed.filter(({ item }) => !isUnread(item));
  const items = listed.map(({ item }) => item);

  const acted = (act: () => void) => () => {
    act();
    onClear();
  };

  const mark = unread.length > 0 ? PANEL_COMMAND.MARK_READ : PANEL_COMMAND.MARK_UNREAD;
  const first = items[0];

  const acts: SelectionGlyphAct[] = [
    ...(onMark === undefined || listed.length === 0
      ? []
      : [
          {
            label: commandWords(mark, COMMAND_PLACE.MENU),
            icon: mark.icon,
            onAct: acted(() => (unread.length > 0 ? markAll(unread, false) : markAll(read, true))),
          },
        ]),
    ...(laters === undefined || first === undefined
      ? []
      : [
          {
            label: LATER_WORDS.LATER,
            icon: <GLYPH.TIME />,
            replayUnmasked: true,
            menu: laterManyGroups(
              items,
              (item) => {
                const later = laters(item);

                return later === undefined
                  ? undefined
                  : {
                      ...later,
                      onLater: (until) => {
                        later.onLater(until);
                        onClear();
                      },
                      onRemove: () => {
                        later.onRemove();
                        onClear();
                      },
                    };
              },
              onPick === undefined
                ? undefined
                : () =>
                    onPick(items, (at) => {
                      const still = items.filter((item) =>
                        chosenNow.current.some((each) => each.item.id === item.id),
                      );

                      for (const item of still) laters(item)?.onLater(at);
                      onClear();
                    }),
            ),
          },
        ]),
    ...(onClose === undefined || open.length === 0
      ? []
      : [
          {
            label: RESOLVE,
            icon: <GLYPH.RESOLVED />,
            onAct: acted(() => onClose(open.map(({ item }) => item))),
          },
        ]),
  ];

  return { acts };
}
