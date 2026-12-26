import {
  ALWAYS_ALLOW,
  type AlwaysAllow,
  APPROVAL_PRESS_WORDS,
  DENY_WHY_WORDS,
  HELD_WORDS,
} from "@repo/features/agent-approval-model";
import { APPROVAL_ANSWER, type ApprovalAnswer } from "@repo/features/agent-approval-wire";
import { BUTTON_VARIANT, ErrorLine, TEXT_FONT, TEXT_TONE, TEXT_VARIANT, Text } from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type ReactNode, useState } from "react";
import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationTitle,
} from "../ai-elements/confirmation.js";

export const DENY_NOTE_WORDS = {
  DENY: APPROVAL_PRESS_WORDS.DENY,
  DENYING: APPROVAL_PRESS_WORDS.DENYING,
  CANCEL: "Cancel",
  LABEL: DENY_WHY_WORDS.LABEL,
  PLACEHOLDER: DENY_WHY_WORDS.PLACEHOLDER,
} as const;

const WORDS = {
  ALLOW: APPROVAL_PRESS_WORDS.ALLOW,
  ALLOW_FOR_AGENT: APPROVAL_PRESS_WORDS.ALLOW_FOR_AGENT,
  ALLOW_SENDERS: APPROVAL_PRESS_WORDS.ALLOW_SENDERS,
  ALLOWING: APPROVAL_PRESS_WORDS.ALLOWING,
  DENY: DENY_NOTE_WORDS.DENY,
} as const;

const ALWAYS_WORDS = {
  [ALWAYS_ALLOW.AGENT]: WORDS.ALLOW_FOR_AGENT,
  [ALWAYS_ALLOW.SENDERS]: WORDS.ALLOW_SENDERS,
  [ALWAYS_ALLOW.NONE]: WORDS.ALLOW_FOR_AGENT,
} as const satisfies Record<AlwaysAllow, string>;

export interface DenyNoteDoors {
  readonly busy: boolean;
  readonly maxLength: number | undefined;
  readonly onDeny: (message: string | undefined) => void;
  readonly onCancel: () => void;
}

export function ApprovalConfirmation({
  about,
  answering,
  error,
  noteMaxLength,
  note,
  command,
  offer,
  onAnswer,
}: {
  about: string | undefined;
  answering?: ApprovalAnswer | undefined;
  error?: ShownError | undefined;
  noteMaxLength?: number | undefined;
  note: (doors: DenyNoteDoors) => ReactNode;
  command?: string | undefined;
  offer: AlwaysAllow;
  onAnswer: (action: ApprovalAnswer, message?: string) => void;
}): React.JSX.Element {
  const [denying, setDenying] = useState(false);
  const out = answering !== undefined;

  const doors: DenyNoteDoors = {
    busy: answering === APPROVAL_ANSWER.DENY,
    maxLength: noteMaxLength,
    onDeny: (message) => onAnswer(APPROVAL_ANSWER.DENY, message),
    onCancel: () => setDenying(false),
  };

  return (
    <Confirmation>
      <ConfirmationTitle>{HELD_WORDS.WAITING}</ConfirmationTitle>
      {about === undefined ? null : (
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          <ReplayPrivate>{about}</ReplayPrivate>
        </Text>
      )}
      {denying ? (
        note(doors)
      ) : (
        <ConfirmationActions>
          <ConfirmationAction
            variant={BUTTON_VARIANT.QUIET}
            disabled={out}
            onClick={() => setDenying(true)}
          >
            {WORDS.DENY}
          </ConfirmationAction>
          {offer === ALWAYS_ALLOW.NONE ? null : (
            <ConfirmationAction
              variant={BUTTON_VARIANT.OUTLINE}
              disabled={out && answering !== APPROVAL_ANSWER.ALLOW_FOR_AGENT}
              busy={answering === APPROVAL_ANSWER.ALLOW_FOR_AGENT}
              busyLabel={WORDS.ALLOWING}
              onClick={() => onAnswer(APPROVAL_ANSWER.ALLOW_FOR_AGENT)}
            >
              {command === undefined ? (
                ALWAYS_WORDS[offer]
              ) : (
                <>
                  {`${ALWAYS_WORDS[offer]} `}
                  <Text as="span" variant={TEXT_VARIANT.LABEL} font={TEXT_FONT.MONO}>
                    <ReplayPrivate>{command}</ReplayPrivate>
                  </Text>
                </>
              )}
            </ConfirmationAction>
          )}
          <ConfirmationAction
            variant={BUTTON_VARIANT.PRIMARY}
            disabled={out && answering !== APPROVAL_ANSWER.ALLOW}
            busy={answering === APPROVAL_ANSWER.ALLOW}
            busyLabel={WORDS.ALLOWING}
            onClick={() => onAnswer(APPROVAL_ANSWER.ALLOW)}
          >
            {WORDS.ALLOW}
          </ConfirmationAction>
        </ConfirmationActions>
      )}
      <ErrorLine error={error} />
    </Confirmation>
  );
}
