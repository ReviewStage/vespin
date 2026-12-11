import { RESTORE_FILES_WORDS, REWIND_WORDS, revertAsk } from "@repo/features/agent-rewind-model";
import type { MessageAttachment } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  Checkbox,
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  HeldMessageAction,
  useConfirmDialog,
} from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH } from "@repo/ui/icons";
import { createContext, type ReactNode, useContext, useState } from "react";
import { MessageAction } from "../ai-elements/message.js";
import { confirmFailure } from "../failure-report.js";
import type { EditComposerDoors } from "./edit-composer.js";

function revertQuestion(takes: string | undefined, restoring: boolean): DialogQuestion {
  return {
    ...revertAsk(takes, restoring),
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
    bodyReplayMasked: takes !== undefined,
  };
}

interface RewindDoors {
  readonly editing: string | undefined;
  readonly onEdit: (messageId: string) => void;
  readonly onCancelEdit: () => void;
  readonly onSendEdit: (
    messageId: string,
    words: string,
    attachments: readonly MessageAttachment[],
    restoreFiles: boolean,
  ) => void;
  readonly editor: () => Omit<
    EditComposerDoors,
    "cuts" | "takes" | "restorable" | "onCancel" | "onSend"
  >;
  readonly onRevert: (lineId: string, restoreFiles: boolean) => void;
  readonly revertsAt: ReadonlyMap<string, string>;
  readonly editable: ReadonlySet<string>;
  readonly followed: ReadonlySet<string>;
  readonly revertTakes: ReadonlyMap<string, string>;
  readonly editTakes: ReadonlyMap<string, string>;
  readonly restorable: ReadonlySet<string>;
}

const RewindContext = createContext<RewindDoors | undefined>(undefined);

export function RewindProvider({
  value,
  children,
}: {
  value: RewindDoors | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  return <RewindContext value={value}>{children}</RewindContext>;
}

export function EditMessageAction({ messageId }: { messageId: string }): ReactNode {
  const doors = useContext(RewindContext);

  if (doors === undefined || !doors.editable.has(messageId)) return null;

  return (
    <MessageAction
      label={REWIND_WORDS.EDIT}
      tooltip={REWIND_WORDS.EDIT}
      onClick={() => doors.onEdit(messageId)}
    >
      <GLYPH.RENAME />
    </MessageAction>
  );
}

export function RevertMessageAction({ messageId }: { messageId: string }): ReactNode {
  const doors = useContext(RewindContext);
  const lineId = doors?.revertsAt.get(messageId);
  const restorable = lineId !== undefined && doors?.restorable.has(lineId) === true;
  const [restoring, setRestoring] = useState(false);

  const confirm = useConfirmDialog(
    { subject: lineId !== undefined, surfaceOpen: true },
    neverBusyAct(() => {
      if (lineId !== undefined) doors?.onRevert(lineId, restorable && restoring);
    }),
    confirmFailure(FAILURE_SURFACE.AGENT_REWIND),
  );

  if (doors === undefined || lineId === undefined) return null;

  return (
    <HeldMessageAction>
      <MessageAction
        label={REWIND_WORDS.REVERT}
        tooltip={REWIND_WORDS.REVERT}
        onClick={() => {
          setRestoring(false);
          confirm.ask();
        }}
      >
        <GLYPH.GO_BACK />
      </MessageAction>
      <ConfirmDialog
        open
        confirm={confirm}
        question={revertQuestion(doors.revertTakes.get(messageId), restorable && restoring)}
      >
        {restorable ? (
          <Checkbox checked={restoring} onChange={setRestoring}>
            {RESTORE_FILES_WORDS}
          </Checkbox>
        ) : undefined}
      </ConfirmDialog>
    </HeldMessageAction>
  );
}

export function useEditingMessageId(): string | undefined {
  return useContext(RewindContext)?.editing;
}

export function useMessageEdit(messageId: string): EditComposerDoors | undefined {
  const doors = useContext(RewindContext);

  if (doors === undefined || doors.editing !== messageId) return undefined;

  return {
    ...doors.editor(),
    onCancel: doors.onCancelEdit,
    cuts: doors.followed.has(messageId),
    takes: doors.editTakes.get(messageId),
    restorable: doors.restorable.has(messageId),
    onSend: (words, attachments, restoreFiles) =>
      doors.onSendEdit(messageId, words, attachments, restoreFiles),
  };
}
