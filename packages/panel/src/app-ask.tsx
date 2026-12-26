import {
  APP_ICON_SIZE,
  AppIcon,
  BUTTON_VARIANT,
  Button,
  CHOICE_LOOK,
  ChoiceList,
  DIALOG_ROLE,
  DIALOG_SIZE,
  Dialog,
  GAP,
  Inline,
  LAYOUT_ELEMENT,
} from "@repo/ui";
import { useRef, useState } from "react";
import { AskMachine } from "./ask-machine.js";
import { AskNoteField, useAskNote } from "./ask-note.js";
import { AskTimeLeft } from "./ask-time-left.js";
import type { NamedMachine } from "./tasks/on-machine.js";

const ALLOW_SCOPE = {
  ALWAYS: "always",
  ONCE: "once",
} as const;

type AllowScope = (typeof ALLOW_SCOPE)[keyof typeof ALLOW_SCOPE];

const SCOPE_OPTIONS = [
  { value: ALLOW_SCOPE.ALWAYS, label: "Always allow", badge: "Recommended" },
  { value: ALLOW_SCOPE.ONCE, label: "Allow once" },
] as const;

export interface AskedApp {
  readonly name: string;
  readonly iconSrc?: string | undefined;
}

export function AppAsk({
  open,
  app,
  onAllowOnce,
  onAllowAlways,
  onDeny,
  expiresAt,
  noteMaxLength,
  onExited,
  machine,
}: {
  open: boolean;
  app: AskedApp;
  onAllowOnce: () => void;
  onAllowAlways: () => void;
  onDeny: (note: string | undefined) => void;
  expiresAt: number;
  noteMaxLength: number;
  onExited?: (() => void) | undefined;
  machine?: NamedMachine | undefined;
}): React.JSX.Element {
  const deny = useRef<HTMLButtonElement | null>(null);
  const note = useAskNote();
  const denied = () => onDeny(note.note);
  const [scope, setScope] = useState<readonly AllowScope[]>([ALLOW_SCOPE.ALWAYS]);
  const allow = scope[0] === ALLOW_SCOPE.ALWAYS ? onAllowAlways : onAllowOnce;

  return (
    <Dialog
      open={open}
      role={DIALOG_ROLE.ALERT_DIALOG}
      size={DIALOG_SIZE.WIDE}
      title={
        <Inline as={LAYOUT_ELEMENT.SPAN} gap={GAP.CONTROL} wrap={false}>
          <AppIcon src={app.iconSrc} size={APP_ICON_SIZE.LEAD} />
          <span>Let agents use {app.name}?</span>
        </Inline>
      }
      subtitle={
        machine === undefined ? undefined : (
          <>
            On <AskMachine machine={machine} />
          </>
        )
      }
      subtitleReplayMasked={machine !== undefined}
      initialFocus={deny}
      onDismiss={() => onDeny(undefined)}
      onExited={onExited}
      actionsStart={<AskTimeLeft expiresAt={expiresAt} />}
      actions={
        <>
          <Button ref={deny} variant={BUTTON_VARIANT.QUIET} onClick={denied}>
            {note.denyLabel}
          </Button>
          <Button variant={BUTTON_VARIANT.PRIMARY} onClick={allow}>
            Allow
          </Button>
        </>
      }
    >
      <ChoiceList
        legend="How often to allow"
        look={CHOICE_LOOK.MARKED}
        options={SCOPE_OPTIONS}
        value={scope}
        onChange={setScope}
      />
      <AskNoteField note={note} maxLength={noteMaxLength} onDeny={denied} />
    </Dialog>
  );
}
