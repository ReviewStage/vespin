import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { InboxFields, InboxRow } from "@repo/features/inbox-digest";
import {
  type InboxAnyHolder,
  type InboxListed,
  type InboxOpened,
  isUnread,
  nodOnOpen,
  settledOnRead,
} from "@repo/features/inbox-list-model";
import { REMIND_WORDS, remindWords } from "@repo/features/inbox-remind-times";
import { markedNote, REMIND_REFUSED } from "@repo/features/inbox-write-words";
import { FAILURE_SURFACE, type FailureAbout } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { STATUS_TONE } from "@repo/ui";
import { afterPaint } from "@repo/ui/after-paint";
import { GLYPH } from "@repo/ui/icons";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { firstNotKept, KEPT, type Kept, notKept, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useAppCommand } from "../app-commands.js";
import { useMutationCalls } from "../mutation-calls.js";
import { useToast } from "../toast.js";
import { inboxItemChip } from "../toast-chip.js";
import { useInboxAcknowledger } from "./inbox-acknowledge.js";
import type { InboxReminder, RemindSaying } from "./inbox-remind.js";
import { useInboxPresses } from "./inbox-writes.js";
import type { TaskInboxControl } from "./use-task-inbox.js";

export interface MarkSaying {
  readonly quiet?: boolean | undefined;
}

export interface UnreadFrom {
  readonly messageId: string;
  readonly sentAt: number;
}

export interface InboxReadMarks {
  readonly onMark: (item: InboxRow, unread: boolean, saying?: MarkSaying) => Promise<Kept>;
  readonly onMarkUnreadFrom: (item: InboxFields, from: UnreadFrom) => Promise<Kept>;
  readonly onOpenRead: (item: InboxFields, unread: boolean) => Promise<Kept>;
  readonly onMarkAll: (items: readonly InboxRow[], onRefused?: () => void) => void;
  readonly onMarkEach: (items: readonly InboxRow[], onRefused?: () => void) => void;
  readonly onRemind: InboxReminder;
}

const unreached = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

export function useInboxReadMarks({
  workspaceId,
  readerId,
}: {
  workspaceId: string | undefined;
  readerId: string | undefined;
}): InboxReadMarks {
  const toast = useToast();

  const { mutateAsync: sendReadState } = useMutationCalls(
    actMutation(ACT_KIND.AGENTS_INBOX_READ_STATE),
  );

  const { mutateAsync: sendReadAll } = useMutationCalls(
    actMutation(ACT_KIND.AGENTS_INBOX_READ_ALL),
  );

  const { mutateAsync: sendRemind } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_REMIND));

  const refused = useCallback(
    (words: string, cause: unknown, about: FailureAbout) =>
      toast({
        replayUnmasked: true,
        words,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.INBOX_MARK, cause, about },
      }),
    [toast],
  );

  const acknowledge = useInboxAcknowledger();

  const nodAll = useCallback(
    (items: readonly InboxRow[]) => {
      const now = Date.now();
      const nodding = items.filter((item) => settledOnRead(item, readerId, now));

      if (nodding.length > 0) acknowledge(nodding);
    },
    [acknowledge, readerId],
  );

  const sendMark = useCallback(
    (item: InboxFields, unread: boolean, saying?: MarkSaying, from?: UnreadFrom): Promise<Kept> =>
      sendReadState(
        from === undefined
          ? { itemId: item.id, unread }
          : { itemId: item.id, unread, unreadFrom: from },
      )
        .catch(unreached)
        .then((answer) => {
          if (!("failure" in answer)) return KEPT;

          if (saying?.quiet !== true) {
            refused(markedNote(unread, 0, 1), answer, { inboxItemId: item.id, workspaceId });
          }

          return notKept(answer);
        }),
    [sendReadState, workspaceId, refused],
  );

  const onMark = useCallback(
    (item: InboxRow, unread: boolean, saying?: MarkSaying): Promise<Kept> => {
      if (!unread) nodAll([item]);

      return sendMark(item, unread, saying);
    },
    [sendMark, nodAll],
  );

  const onMarkUnreadFrom = useCallback(
    (item: InboxFields, from: UnreadFrom): Promise<Kept> => sendMark(item, true, undefined, from),
    [sendMark],
  );

  const onMarkAll = useCallback(
    (items: readonly InboxRow[], onRefused?: () => void) => {
      nodAll(items);
      const itemIds = items.flatMap((item) => (isUnread(item) ? [item.id] : []));

      if (itemIds.length === 0) return;
      sendReadAll({
        ...(workspaceId === undefined ? undefined : { workspaceId }),
        itemIds,
      })
        .catch(unreached)
        .then((answer) => {
          if (!("failure" in answer)) return;
          refused(markedNote(false, 0, itemIds.length), answer, { workspaceId });
          onRefused?.();
        });
    },
    [sendReadAll, nodAll, workspaceId, refused],
  );

  const onMarkEach = useCallback(
    (items: readonly InboxRow[], onRefused?: () => void) => {
      nodAll(items);
      const marking = items.filter(isUnread);

      if (marking.length === 0) return;
      void Promise.all(marking.map((item) => sendMark(item, false, { quiet: true }))).then(
        (taken) => {
          const landed = taken.filter((each) => each.kept).length;

          if (landed === marking.length) return;
          refused(markedNote(false, landed, marking.length - landed), firstNotKept(taken)?.cause, {
            workspaceId,
          });
          onRefused?.();
        },
      );
    },
    [sendMark, nodAll, workspaceId, refused],
  );

  const { remind } = useInboxPresses();

  const onRemind = useCallback(
    (
      item: InboxFields,
      until: number | null,
      saying?: RemindSaying,
      messageId?: string,
    ): Promise<Kept> => {
      const on = until === null ? undefined : messageId;

      const pressed =
        until === null || saying?.quiet === true ? undefined : remind([item], until, on);

      return sendRemind(
        on === undefined ? { itemId: item.id, until } : { itemId: item.id, until, messageId: on },
      )
        .catch(unreached)
        .then((answer) => {
          if ("failure" in answer) {
            refused(until === null ? REMIND_REFUSED.CLEAR : REMIND_REFUSED.SET, answer, {
              inboxItemId: item.id,
              workspaceId,
            });

            return notKept(answer);
          }

          if (pressed !== undefined && until !== null) {
            const when = remindWords(until, Date.now());
            const said = pressed.keep(`${REMIND_WORDS.SET} ${when}`);
            const chip = inboxItemChip([item]);

            if (said !== undefined) {
              toast({ ...said, glyph: GLYPH.TIME, words: REMIND_WORDS.SET, chip, afterChip: when });
            }
          }

          return KEPT;
        });
    },
    [sendRemind, remind, workspaceId, refused, toast],
  );

  return useMemo(
    () => ({ onMark, onMarkUnreadFrom, onMarkAll, onMarkEach, onOpenRead: sendMark, onRemind }),
    [onMark, onMarkUnreadFrom, onMarkAll, onMarkEach, sendMark, onRemind],
  );
}

export function useReadOnOpen({
  shown,
  chosen,
  active,
  marks,
}: {
  shown: InboxFields | undefined;
  chosen: InboxRow | undefined;
  active: boolean;
  marks: Pick<InboxReadMarks, "onMark" | "onOpenRead">;
}): void {
  const { onMark, onOpenRead } = marks;
  const readOn = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (shown === undefined) {
      readOn.current = undefined;

      return;
    }

    if (readOn.current === shown.id) return;
    readOn.current = shown.id;

    if (isUnread(shown)) afterPaint(() => onOpenRead(shown, false));
  }, [shown, onOpenRead]);
  useAppCommand(
    APP_COMMAND.TOGGLE_READ,
    active && chosen !== undefined ? () => onMark(chosen, !isUnread(chosen)) : undefined,
  );
}

export function useNodOnOpen({
  shown,
  readerId,
  control,
}: {
  shown: InboxListed<InboxAnyHolder> | undefined;
  readerId: string | undefined;
  control: Pick<TaskInboxControl, "drawn" | "failed" | "draftOf" | "onAcknowledge">;
}): void {
  const opened = useRef<InboxOpened | undefined>(undefined);
  const { drawn, failed, draftOf, onAcknowledge } = control;
  useEffect(() => {
    if (shown === undefined) {
      opened.current = undefined;

      return;
    }

    if (!drawn || failed || readerId === undefined) return;
    const { item } = shown;
    const opening = nodOnOpen(opened.current, item, readerId, draftOf(item));
    opened.current = opening.opened;

    if (opening.nods) afterPaint(() => onAcknowledge(item));
  }, [shown, readerId, drawn, failed, draftOf, onAcknowledge]);
}
