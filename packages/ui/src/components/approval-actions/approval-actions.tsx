import { APPROVAL_PRESS_WORDS, DENY_WHY_WORDS } from "@repo/features/agent-approval-model";
import { type ReactNode, useState } from "react";
import type { ShownError } from "../../reported-failure.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { ErrorLine } from "../error-line/error-line.js";
import { GAP, Inline, Stack } from "../layout/layout.js";
import { TEXT_FONT, TEXT_VARIANT, Text } from "../text/text.js";

export const APPROVAL_ACTION = {
  ALLOW: "allow",
  ALLOW_FOR_AGENT: "allow_for_agent",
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
  DENY: DENY_NOTE_WORDS.DENY,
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

export function ApprovalActions({
  answering,
  error,
  noteMaxLength,
  note,
  command,
  offer = APPROVAL_OFFER.ONCE_OR_ALWAYS,
  onAnswer,
}: {
  answering?: ApprovalAction | undefined;
  error?: ShownError | undefined;
  noteMaxLength?: number | undefined;
  note: (doors: DenyNoteDoors) => ReactNode;
  command?: string | undefined;
  offer?: ApprovalOffer | undefined;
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
        note(doors)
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
            </Button>
          )}
          <Button variant={BUTTON_VARIANT.OUTLINE} disabled={out} onClick={() => setDenying(true)}>
            {WORDS.DENY}
          </Button>
        </Inline>
      )}
      <ErrorLine error={error} />
    </Stack>
  );
}
