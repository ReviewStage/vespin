import { useRef, useState } from "react";
import { APP_ICON_SIZE, AppIcon } from "../app-icon/app-icon.js";
import { AskDeadline } from "../ask-deadline/ask-deadline.js";
import { AskNoteField, useAskNote } from "../ask-note/ask-note.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { CHOICE_LOOK, ChoiceList } from "../choice-list/choice-list.js";
import { DIALOG_ROLE, DIALOG_SIZE, Dialog } from "../dialog/dialog.js";
import { GAP, Inline, Stack } from "../layout/layout.js";
import { TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

const SUBTITLE = "An agent wants to see and control an app.";

const WHAT_IT_DOES =
  "It reads the app's windows and clicks and types in them in the background, with its own cursor, while you keep working.";

const ALLOW_SCOPE = {
  ALWAYS: "always",
  ONCE: "once",
} as const;

type AllowScope = (typeof ALLOW_SCOPE)[keyof typeof ALLOW_SCOPE];

const SCOPE_OPTIONS = [
  {
    value: ALLOW_SCOPE.ALWAYS,
    label: "Always allow",
    detail: "Agents use this app without asking",
    badge: "Recommended",
  },
  { value: ALLOW_SCOPE.ONCE, label: "Allow once", detail: "For the agent that asked" },
] as const;

export interface AskedApp {
  readonly name: string;
  readonly bundleId?: string | undefined;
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
  machineName,
}: {
  open: boolean;
  app: AskedApp;
  onAllowOnce: () => void;
  onAllowAlways: () => void;
  onDeny: (note: string | undefined) => void;
  expiresAt: number;
  noteMaxLength: number;
  onExited?: (() => void) | undefined;
  machineName?: string | undefined;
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
      title={`Let agents use ${app.name}?`}
      subtitle={
        machineName === undefined
          ? SUBTITLE
          : `An agent wants to see and control an app on ${machineName}.`
      }
      initialFocus={deny}
      onDismiss={() => onDeny(undefined)}
      onExited={onExited}
      actionsStart={<AskDeadline expiresAt={expiresAt} />}
      actions={
        <>
          <Button ref={deny} variant={BUTTON_VARIANT.OUTLINE} onClick={denied}>
            {note.denyLabel}
          </Button>
          <Button variant={BUTTON_VARIANT.PRIMARY} onClick={allow}>
            Allow
          </Button>
        </>
      }
    >
      <Inline gap={GAP.FIELD} wrap={false}>
        <AppIcon src={app.iconSrc} size={APP_ICON_SIZE.CARD} />
        <Stack gap={GAP.TIGHT}>
          <Text>{app.name}</Text>
          {app.bundleId === undefined ? null : (
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {app.bundleId}
            </Text>
          )}
        </Stack>
      </Inline>
      <Text tone={TEXT_TONE.MUTED}>{WHAT_IT_DOES}</Text>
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
