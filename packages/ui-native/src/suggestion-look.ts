import { REPLY_BUTTON_ACTION, type ReplyButtonActionKind } from "@repo/features/reply-button-wire";

export const SUGGESTION_LOOK = {
  OFFERED: "offered",
  REACHED: "reached",
} as const;

export type SuggestionLook =
  | {
      readonly look: typeof SUGGESTION_LOOK.OFFERED;
      readonly suggests: ReplyButtonActionKind;
      readonly label: string;
      readonly onPress: () => void;
    }
  | {
      readonly look: typeof SUGGESTION_LOOK.REACHED;
      readonly suggests: ReplyButtonActionKind;
      readonly name: string;
      readonly onPress: () => void;
    };

export const SUGGESTION_SENT_WORDS = {
  [REPLY_BUTTON_ACTION.START]: "Started",
  [REPLY_BUTTON_ACTION.SEND]: "Sent",
} as const satisfies Record<ReplyButtonActionKind, string>;

const SUGGESTION_WORD = "Suggestion";

export function suggestionHeard(look: SuggestionLook): string {
  return look.look === SUGGESTION_LOOK.OFFERED
    ? `${SUGGESTION_WORD}: ${look.label}`
    : `${look.name}, ${SUGGESTION_SENT_WORDS[look.suggests]}`;
}
