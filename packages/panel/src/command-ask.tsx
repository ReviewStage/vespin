import {
  BUTTON_VARIANT,
  Button,
  CHOICE_LOOK,
  ChoiceList,
  CODE_CARD_TITLE,
  CodeCard,
  DIALOG_ROLE,
  DIALOG_SIZE,
  Dialog,
  FILE_TEXT_EXTENT,
  FILE_TEXT_FRAME,
  FileText,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useRef, useState } from "react";
import { AskMachine } from "./ask-machine.js";
import { AskNoteField, useAskNote } from "./ask-note.js";
import { AskTimeLeft } from "./ask-time-left.js";
import type { NamedMachine } from "./tasks/on-machine.js";

const TITLE = "Run on this Mac?";

const SUBTITLE = "An agent wants to run a command.";

const COMMAND_LABEL = "The command";

const ALLOW_SCOPE = {
  ALWAYS: "always",
  ONCE: "once",
} as const;

type AllowScope = (typeof ALLOW_SCOPE)[keyof typeof ALLOW_SCOPE];

function scopeOptions(machineName: string | undefined) {
  return [
    {
      value: ALLOW_SCOPE.ALWAYS,
      label: "Always allow",
      detail: `Agents run commands on ${machineName ?? "this Mac"} without asking`,
      badge: "Recommended",
      replayMasked: machineName !== undefined,
    },
    { value: ALLOW_SCOPE.ONCE, label: "Just this once" },
  ] as const;
}

export function CommandAsk({
  open,
  command,
  onAllowOnce,
  onAllowAlways,
  onDeny,
  expiresAt,
  noteMaxLength,
  onExited,
  copy,
  machine,
}: {
  open: boolean;
  command: string;
  onAllowOnce: () => void;
  onAllowAlways: () => void;
  onDeny: (note: string | undefined) => void;
  expiresAt: number;
  noteMaxLength: number;
  onExited?: (() => void) | undefined;
  copy: (text: string) => Promise<void>;
  machine?: NamedMachine | undefined;
}): React.JSX.Element {
  const deny = useRef<HTMLButtonElement | null>(null);
  const note = useAskNote();
  const denied = () => onDeny(note.note);
  const [scope, setScope] = useState<readonly AllowScope[]>([ALLOW_SCOPE.ALWAYS]);
  const run = scope[0] === ALLOW_SCOPE.ALWAYS ? onAllowAlways : onAllowOnce;

  return (
    <Dialog
      open={open}
      role={DIALOG_ROLE.ALERT_DIALOG}
      size={DIALOG_SIZE.WIDE}
      title={
        machine === undefined ? (
          TITLE
        ) : (
          <>
            Run on <AskMachine machine={machine} />?
          </>
        )
      }
      titleReplayMasked={machine !== undefined}
      subtitle={SUBTITLE}
      initialFocus={deny}
      onDismiss={() => onDeny(undefined)}
      onExited={onExited}
      actionsStart={<AskTimeLeft expiresAt={expiresAt} />}
      actions={
        <>
          <Button ref={deny} variant={BUTTON_VARIANT.QUIET} onClick={denied}>
            {note.denyLabel}
          </Button>
          <Button variant={BUTTON_VARIANT.PRIMARY} onClick={run}>
            Run
          </Button>
        </>
      }
    >
      <CodeCard
        glyph={<GLYPH.TERMINAL />}
        title="Shell"
        titleIs={CODE_CARD_TITLE.WORDS}
        body={
          <FileText
            text={command}
            label={COMMAND_LABEL}
            extent={FILE_TEXT_EXTENT.BRIEF}
            frame={FILE_TEXT_FRAME.CARD_BODY}
          />
        }
        copied={command}
        copy={copy}
      />
      <ChoiceList
        legend="How often to allow"
        look={CHOICE_LOOK.MARKED}
        options={scopeOptions(machine?.name)}
        value={scope}
        onChange={setScope}
      />
      <AskNoteField note={note} maxLength={noteMaxLength} onDeny={denied} />
    </Dialog>
  );
}
