import {
  ALWAYS_ALLOW_COMMAND_WORDS,
  APPROVAL_PRESS_WORDS,
  DENY_WHY_WORDS,
} from "@repo/features/agent-approval-model";
import { type ReactNode, useState } from "react";
import type { ShownError } from "../../reported-failure.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { ErrorLine } from "../error-line/error-line.js";
import { GAP, Inline, Stack } from "../layout/layout.js";
import { TEXT_FONT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TextField } from "../text-field/text-field.js";

export const APPROVAL_ACTION = {
  ALLOW: "allow",
  ALLOW_FOR_AGENT: "allow_for_agent",
  ALLOW_FOR_TOOL: "allow_for_tool",
  DENY: "deny",
} as const;

export type ApprovalAction = (typeof APPROVAL_ACTION)[keyof typeof APPROVAL_ACTION];

export const DENY_NOTE_WORDS = {
  DENY: APPROVAL_PRESS_WORDS.DENY,
  DENYING: APPROVAL_PRESS_WORDS.DENYING,
  CANCEL: "Cancel",
  LABEL: DENY_WHY_WORDS.LABEL,
  PLACEHOLDER: DENY_WHY_WORDS.PLACEHOLDER,
} as const;

export const APPROVAL_COMMAND_PLACE = {
  IN_PRESS: "in-press",
  UNDER: "under",
} as const;

export type ApprovalCommandPlace =
  (typeof APPROVAL_COMMAND_PLACE)[keyof typeof APPROVAL_COMMAND_PLACE];

export const APPROVAL_OFFER = {
  ONCE_OR_ALWAYS: "once-or-always",
  ONCE_OR_SENDERS: "once-or-senders",
  ONCE: "once",
} as const;

export type ApprovalOffer = (typeof APPROVAL_OFFER)[keyof typeof APPROVAL_OFFER];

const WORDS = {
  ALLOW: APPROVAL_PRESS_WORDS.ALLOW,
  ALLOW_FOR_AGENT: APPROVAL_PRESS_WORDS.ALLOW_FOR_AGENT,
  ALLOW_SENDERS: APPROVAL_PRESS_WORDS.ALLOW_SENDERS,
  ALLOWING: APPROVAL_PRESS_WORDS.ALLOWING,
  ...DENY_NOTE_WORDS,
} as const;

const ALWAYS_WORDS = {
  [APPROVAL_OFFER.ONCE_OR_ALWAYS]: WORDS.ALLOW_FOR_AGENT,
  [APPROVAL_OFFER.ONCE_OR_SENDERS]: WORDS.ALLOW_SENDERS,
  [APPROVAL_OFFER.ONCE]: WORDS.ALLOW_FOR_AGENT,
} as const satisfies Record<ApprovalOffer, string>;

export interface DenyNoteDoors {
  readonly busy: boolean;
  readonly maxLength: number | undefined;
  readonly onDeny: (message: string | undefined) => void;
  readonly onCancel: () => void;
}

function CommandWords({
  variant,
  children,
}: {
  variant: typeof TEXT_VARIANT.LABEL | typeof TEXT_VARIANT.CAPTION;
  children: string;
}): React.JSX.Element {
  return (
    <Text as="span" variant={variant} font={TEXT_FONT.MONO}>
      {children}
    </Text>
  );
}

function DenyNote({ busy, maxLength, onDeny, onCancel }: DenyNoteDoors): React.JSX.Element {
  const [words, setWords] = useState("");

  const deny = () => {
    if (busy) return;
    const message = words.trim();
    onDeny(message === "" ? undefined : message);
  };

  return (
    <Inline gap={GAP.CONTROL} grow>
      <Inline gap={GAP.CONTROL} grow>
        <TextField
          label={WORDS.LABEL}
          placeholder={WORDS.PLACEHOLDER}
          value={words}
          onChange={setWords}
          maxLength={maxLength}
          autoFocus
          readOnly={busy}
          onEnter={deny}
          onEscape={busy ? undefined : onCancel}
        />
      </Inline>
      <Inline gap={GAP.CONTROL} wrap={false}>
        <Button
          variant={BUTTON_VARIANT.DANGER}
          busy={busy}
          busyLabel={WORDS.DENYING}
          onClick={deny}
        >
          {WORDS.DENY}
        </Button>
        <Button variant={BUTTON_VARIANT.QUIET} disabled={busy} onClick={onCancel}>
          {WORDS.CANCEL}
        </Button>
      </Inline>
    </Inline>
  );
}

export function ApprovalActions({
  answering,
  error,
  noteMaxLength,
  note,
  command,
  commandPlace = APPROVAL_COMMAND_PLACE.IN_PRESS,
  offer = APPROVAL_OFFER.ONCE_OR_ALWAYS,
  toolAlways,
  onAnswer,
}: {
  answering?: ApprovalAction | undefined;
  error?: ShownError | undefined;
  noteMaxLength?: number | undefined;
  note?: ((doors: DenyNoteDoors) => ReactNode) | undefined;
  command?: string | undefined;
  commandPlace?: ApprovalCommandPlace | undefined;
  offer?: ApprovalOffer | undefined;
  toolAlways?: string | undefined;
  onAnswer: (action: ApprovalAction, message?: string) => void;
}): React.JSX.Element {
  const [denying, setDenying] = useState(false);
  const out = answering !== undefined;

  const doors: DenyNoteDoors = {
    busy: answering === APPROVAL_ACTION.DENY,
    maxLength: noteMaxLength,
    onDeny: (message) => onAnswer(APPROVAL_ACTION.DENY, message),
    onCancel: () => setDenying(false),
  };

  return (
    <Stack gap={GAP.TIGHT}>
      {denying ? (
        note === undefined ? (
          <DenyNote {...doors} />
        ) : (
          note(doors)
        )
      ) : (
        <Inline gap={GAP.CONTROL}>
          <Button
            variant={BUTTON_VARIANT.PRIMARY}
            disabled={out && answering !== APPROVAL_ACTION.ALLOW}
            busy={answering === APPROVAL_ACTION.ALLOW}
            busyLabel={WORDS.ALLOWING}
            onClick={() => onAnswer(APPROVAL_ACTION.ALLOW)}
          >
            {WORDS.ALLOW}
          </Button>
          {offer === APPROVAL_OFFER.ONCE ? null : (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              disabled={out && answering !== APPROVAL_ACTION.ALLOW_FOR_AGENT}
              busy={answering === APPROVAL_ACTION.ALLOW_FOR_AGENT}
              busyLabel={WORDS.ALLOWING}
              onClick={() => onAnswer(APPROVAL_ACTION.ALLOW_FOR_AGENT)}
            >
              {command === undefined || commandPlace !== APPROVAL_COMMAND_PLACE.IN_PRESS ? (
                ALWAYS_WORDS[offer]
              ) : (
                <>
                  {`${ALWAYS_WORDS[offer]} `}
                  <CommandWords variant={TEXT_VARIANT.LABEL}>{command}</CommandWords>
                </>
              )}
            </Button>
          )}
          {toolAlways === undefined ? null : (
            <Button
              variant={BUTTON_VARIANT.OUTLINE}
              disabled={out && answering !== APPROVAL_ACTION.ALLOW_FOR_TOOL}
              busy={answering === APPROVAL_ACTION.ALLOW_FOR_TOOL}
              busyLabel={WORDS.ALLOWING}
              onClick={() => onAnswer(APPROVAL_ACTION.ALLOW_FOR_TOOL)}
            >
              {toolAlways}
            </Button>
          )}
          <Button variant={BUTTON_VARIANT.OUTLINE} disabled={out} onClick={() => setDenying(true)}>
            {WORDS.DENY}
          </Button>
        </Inline>
      )}
      {command === undefined || commandPlace !== APPROVAL_COMMAND_PLACE.UNDER || denying ? null : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {ALWAYS_ALLOW_COMMAND_WORDS.BEFORE}
          <CommandWords variant={TEXT_VARIANT.CAPTION}>{command}</CommandWords>
          {ALWAYS_ALLOW_COMMAND_WORDS.AFTER}
        </Text>
      )}
      <ErrorLine error={error} />
    </Stack>
  );
}
