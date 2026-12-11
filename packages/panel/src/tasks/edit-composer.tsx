import {
  editSendAsk,
  RESTORE_FILES_SHORT_WORDS,
  RESTORE_FILES_WORDS,
} from "@repo/features/agent-rewind-model";
import type { AgentTranscriptMessage, MessageAttachment } from "@repo/features/agent-wire";
import { FAILURE_REASON } from "@repo/features/failure-remedy";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  Checkbox,
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  useConfirmDialog,
} from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { Equal } from "effect";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { uploadedAttachment } from "../attachment-upload.js";
import {
  DRAFT_PLACE,
  type EditPlace,
  EMPTY_DRAFT,
  useDraft,
  useDraftWriter,
} from "../composer-drafts.js";
import { confirmFailure } from "../failure-report.js";
import { fittedAttachments } from "../use-attached-files.js";
import { type LineAttachment, useLineAttachments } from "./agent-pictures.js";
import { useHandedWords } from "./box-words.js";
import { EditInPlaceComposer } from "./edit-in-place-composer.js";
import type { HeldUpdate } from "./refused-send.js";
import type { SkillSource } from "./skill-picker.js";
import type { AgentComposerControl, ComposerNote } from "./use-agent-composer.js";

function sendQuestion(
  takes: string | undefined,
  restoring: boolean,
  cuts: boolean,
): DialogQuestion {
  return {
    ...editSendAsk(takes, restoring, cuts),
    loss: CONFIRM_LOSS.IRREVERSIBLE,
    replayUnmasked: true,
    bodyReplayMasked: takes !== undefined,
  };
}

export interface EditComposerDoors {
  readonly agentId: string;
  readonly keywords?: readonly string[] | undefined;
  readonly skills?: SkillSource | undefined;
  readonly cuts: boolean;
  readonly takes?: string | undefined;
  readonly restorable: boolean;
  readonly onCancel: () => void;
  readonly onSend: (
    words: string,
    attachments: readonly MessageAttachment[],
    restoreFiles: boolean,
  ) => void;
}

function unheld(
  line: readonly LineAttachment[],
  files: readonly MessageAttachment[],
): readonly LineAttachment[] {
  const free = [...files];

  return line.filter((each) => {
    const at = free.findIndex((file) => Equal.equals(file, each.attachment));

    if (at === -1) return true;
    free.splice(at, 1);

    return false;
  });
}

function joined(
  files: readonly MessageAttachment[],
  line: readonly LineAttachment[],
  dropped: readonly string[],
): readonly MessageAttachment[] {
  const joining = unheld(
    line.filter((each) => !dropped.includes(each.key)),
    files,
  ).map((each) => each.attachment);

  return [...files, ...joining];
}

export function EditComposer({
  message,
  words,
  edit,
}: {
  message: AgentTranscriptMessage;
  words: string;
  edit: EditComposerDoors;
}): ReactNode {
  const line = useLineAttachments(message);
  const place: EditPlace = { kind: DRAFT_PLACE.EDIT, agentId: edit.agentId, messageId: message.id };
  const kept = useDraft(place).draft;
  const writer = useDraftWriter();
  const [resumed] = useState(() => kept !== EMPTY_DRAFT);
  const [draft, setDraft] = useState(() => (resumed ? kept.text : words));

  const [attachments, setAttachments] = useState<readonly MessageAttachment[]>(() =>
    resumed
      ? joined(kept.attachments, line.attachments, kept.dropped ?? [])
      : line.attachments.map((each) => each.attachment),
  );

  const held = useRef({ text: draft, attachments, dropped: resumed ? (kept.dropped ?? []) : [] });
  held.current = { ...held.current, text: draft, attachments };
  const offered = useRef(new Set(line.attachments.map((each) => each.key)));

  const keep = (text: string, files: readonly MessageAttachment[]) => {
    const dropped = [
      ...held.current.dropped.filter((key) => !line.attachments.some((each) => each.key === key)),
      ...unheld(line.attachments, files)
        .filter((each) => offered.current.has(each.key))
        .map((each) => each.key),
    ];

    held.current = { text, attachments: files, dropped };

    const asLine =
      text === words &&
      dropped.length === 0 &&
      Equal.equals(
        files,
        line.attachments.map((each) => each.attachment),
      );

    writer.update(place, (was) =>
      asLine
        ? EMPTY_DRAFT
        : {
            ...was,
            text,
            attachments: files,
            dropped: dropped.length === 0 ? undefined : dropped,
          },
    );
  };

  const updateHeld: HeldUpdate = (next) => {
    const moved = next(held.current);

    if (moved === undefined) return;
    setDraft(moved.text);
    setAttachments(moved.attachments);
    keep(moved.text, moved.attachments);
  };

  useEffect(() => {
    const landed = line.attachments.filter((each) => !offered.current.has(each.key));

    if (landed.length === 0) return;

    for (const each of landed) offered.current.add(each.key);
    updateHeld((now) => ({
      ...now,
      attachments: joined(now.attachments, landed, held.current.dropped),
    }));
  });
  const [restoreFiles, setRestoreFiles] = useState(false);
  const restoring = edit.restorable && restoreFiles;
  const asks = edit.cuts || restoring;
  const [fitting, setFitting] = useState(false);
  const [note, setNote] = useState<ComposerNote | undefined>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const send = () => {
    setFitting(true);
    setNote(undefined);
    void fittedAttachments(attachments, uploadedAttachment).then((fitted) => {
      if (!mounted.current) return;
      setFitting(false);

      if (fitted.refusal !== undefined) {
        setNote({
          reason: FAILURE_REASON.OTHER,
          text: fitted.refusal,
          cause: FAILURE_REASON.OTHER,
        });

        return;
      }

      writer.update(place, () => EMPTY_DRAFT);
      edit.onSend(draft, fitted.attachments, restoring);
    });
  };

  const confirm = useConfirmDialog(
    { subject: asks, surfaceOpen: true },
    neverBusyAct(send),
    confirmFailure(FAILURE_SURFACE.MESSAGE_EDIT),
  );

  const submit = () => {
    if (line.reading || fitting) return;

    if (asks) confirm.ask();
    else send();
  };

  const composer: AgentComposerControl = {
    held: { words: useHandedWords(draft), attachments },
    updateHeld,
    sending: fitting,
    note,
    closed: undefined,
    send: submit,
    retry: submit,
    sent: [],
  };

  return (
    <>
      <EditInPlaceComposer
        agentId={edit.agentId}
        composer={composer}
        keywords={edit.keywords}
        skills={edit.skills}
        takesFiles
        sendable={!line.reading && !fitting}
        tools={(narrow) =>
          edit.restorable ? (
            <Checkbox checked={restoreFiles} onChange={setRestoreFiles}>
              {narrow ? RESTORE_FILES_SHORT_WORDS : RESTORE_FILES_WORDS}
            </Checkbox>
          ) : undefined
        }
        onCancel={edit.onCancel}
      />
      <ConfirmDialog
        open
        confirm={confirm}
        question={sendQuestion(edit.takes, restoring, edit.cuts)}
      />
    </>
  );
}
