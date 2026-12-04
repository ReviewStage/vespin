import type { ReactNode } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import {
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  HoverCardRule,
} from "../hover-card/hover-card.js";
import { INLINE_REF_LOOK, INLINE_REF_NAME, InlineRef } from "../inline-ref/inline-ref.js";

export const SUGGESTION_KIND = {
  START: "start",
  SEND: "send",
} as const;

export type SuggestionKind = (typeof SUGGESTION_KIND)[keyof typeof SUGGESTION_KIND];

const HEARD_KIND = "suggestion";

const PRESS_WORDS = {
  [SUGGESTION_KIND.START]:
    "Opens a new agent with this filled in. Nothing starts until you send it.",
  [SUGGESTION_KIND.SEND]:
    "Opens the agent's box with this filled in. Nothing is sent until you send it.",
} as const satisfies Record<SuggestionKind, string>;

const HEAD_WORDS = {
  START: "Suggests a new agent",
  SEND: "Suggests a message to",
} as const;

function SuggestionCard({
  kind,
  target,
  where,
  brief,
}: {
  kind: SuggestionKind;
  target: ReactNode;
  where: ReactNode;
  brief: string;
}): React.JSX.Element {
  return (
    <HoverCard>
      <HoverCardHead
        glyph={<GLYPH.STEER />}
        name={
          kind === SUGGESTION_KIND.START ? (
            <ReplayUnmask>{HEAD_WORDS.START}</ReplayUnmask>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-ui-4">
              <ReplayUnmask>{HEAD_WORDS.SEND}</ReplayUnmask>
              {target}
            </span>
          )
        }
      />
      {kind === SUGGESTION_KIND.START ? where : null}
      <HoverCardRule />
      <HoverCardNote>{brief}</HoverCardNote>
      <HoverCardRule />
      <ReplayUnmask>
        <HoverCardNote>{PRESS_WORDS[kind]}</HoverCardNote>
      </ReplayUnmask>
    </HoverCard>
  );
}

export function Suggestion({
  label,
  kind,
  target,
  where,
  brief,
  onPress,
}: {
  label: string;
  kind: SuggestionKind;
  target?: ReactNode;
  where?: ReactNode;
  brief: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={<GLYPH.STEER />}
      kind={HEARD_KIND}
      label={label}
      name={INLINE_REF_NAME.WHOLE}
      card={<SuggestionCard kind={kind} target={target} where={where} brief={brief} />}
      onPress={onPress}
    />
  );
}

const SENT_WORDS = {
  [SUGGESTION_KIND.START]: "Started",
  [SUGGESTION_KIND.SEND]: "Sent",
} as const satisfies Record<SuggestionKind, string>;

export function SuggestionSent({ kind }: { kind: SuggestionKind }): React.JSX.Element {
  return (
    <ReplayUnmask>
      <span className="ui-suggestion-sent inline-flex items-baseline gap-icon-gap-compact [&>svg]:size-[1em] [&>svg]:self-center">
        <GLYPH.STEER />
        {SENT_WORDS[kind]}
      </span>
    </ReplayUnmask>
  );
}
