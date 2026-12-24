import type { InboxAnyHolder, InboxListed } from "@repo/features/inbox-list-model";
import { LIST_INSET, List, usePageScroll } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type RefObject, useMemo, useState } from "react";
import { inboxRowDraftOf, useInboxRowDrafts } from "../composer-drafts.js";
import { useFindOpen } from "../find-in-tab.js";
import { useInboxDoor } from "../places/routed-doors.js";
import { useSteadyDoor } from "../steady-door.js";
import { useInboxResolver } from "./inbox-close.js";
import { useInboxRowPresses } from "./inbox-columns.js";
import { INBOX_ROW_ESTIMATE_PX, InboxItemRow, inboxRowDraft } from "./inbox-list.js";
import { useInboxRowActs } from "./inbox-row-acts.js";
import { useOpenManagerAsk } from "./manager-chat-ask.js";
import { useItemLaters } from "./message-later.js";
import { anyChoiceOf } from "./use-inbox-listing.js";
import { useInboxReadMarks } from "./use-inbox-read-marks.js";
import type { TasksControl } from "./use-tasks-tab.js";

const ROW_GAP_PX = 2;

export function InboxItemRows({
  label,
  listed,
  tasks,
  needsYouShown = false,
  joinsWalk = false,
}: {
  label: string;
  listed: readonly InboxListed<InboxAnyHolder>[];
  tasks: TasksControl;
  needsYouShown?: boolean;
  joinsWalk?: boolean;
}): React.JSX.Element {
  const drafts = useInboxRowDrafts();
  const rows = useInboxRowPresses();
  const { scroller, shiftedBy } = usePageScroll();
  const finding = useFindOpen();
  const keys = useMemo(() => listed.map(({ item }) => item.id), [listed]);

  const [room] = useState(
    (): RefObject<HTMLElement | null> => ({
      get current() {
        return rows.first() ?? null;
      },
    }),
  );

  const marks = useInboxReadMarks({ workspaceId: tasks.workspace?.id, readerId: tasks.me });
  const laters = useItemLaters();
  const resolve = useInboxResolver();

  const acts = useInboxRowActs({
    doors: {
      onMark: (each, unread, saying) => marks.onMark(each.item, unread, saying),
      onResolve: resolve,
      laters,
    },
    room,
    rowOf: rows.find,
    chosen: undefined,
    shown: tasks.shown,
  });

  const inbox = useInboxDoor(tasks);

  const openManagerAsk = useOpenManagerAsk(tasks);

  const open = useSteadyDoor((each: InboxListed<InboxAnyHolder>) => {
    if (!openManagerAsk(each.item)) inbox.openItem(anyChoiceOf(each));
  });

  return (
    <>
      <ReplayPrivate>
        <List
          label={label}
          inset={LIST_INSET.ROW}
          joinsWalk={joinsWalk}
          run={{
            scroller,
            shiftedBy,
            keys,
            estimate: INBOX_ROW_ESTIMATE_PX,
            gap: ROW_GAP_PX,
            overscan: finding ? keys.length : undefined,
            row: (index, place) => {
              const each = listed[index];

              return each === undefined ? null : (
                <InboxItemRow
                  key={each.item.id}
                  ref={rows.hold(each.item.id)}
                  place={place}
                  listed={each}
                  chosen={false}
                  {...inboxRowDraft(inboxRowDraftOf(drafts, each.item), each.item, false)}
                  models={tasks.agents.models}
                  readerId={tasks.me}
                  needsYouShown={needsYouShown}
                  onChoose={open}
                  {...acts.row}
                />
              );
            },
          }}
        />
      </ReplayPrivate>
      {acts.layers}
    </>
  );
}
