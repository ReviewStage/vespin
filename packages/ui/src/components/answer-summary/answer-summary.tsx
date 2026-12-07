import {
  CHAT_STAMP_MARK,
  type ChatStampMark,
  RESOLVE_SHOWN,
  WITHDRAW_SHOWN,
} from "@repo/features/manager-chat-ask";
import type { ReactNode } from "react";
import { GLYPH } from "../../icons/icons.js";
import { STATUS_TONE } from "../../status-tone.js";
import { Badge } from "../badge/badge.js";

function SettleStamp({
  mark,
  icon,
  words,
}: {
  mark: ChatStampMark;
  icon: ReactNode;
  words: string;
}): React.JSX.Element {
  return (
    <span
      className="ui-answer-stamp mb-tight-gap inline-flex max-w-full self-start"
      data-answer-stamp={mark}
    >
      <Badge tone={STATUS_TONE.NEUTRAL} icon={icon}>
        {words}
      </Badge>
    </span>
  );
}

export function ResolveSummary(): React.JSX.Element {
  return (
    <SettleStamp
      mark={CHAT_STAMP_MARK.RESOLVED}
      icon={<GLYPH.RESOLVED aria-hidden="true" />}
      words={RESOLVE_SHOWN.stamp.words}
    />
  );
}

export function WithdrawSummary(): React.JSX.Element {
  return (
    <SettleStamp
      mark={CHAT_STAMP_MARK.WITHDREW}
      icon={<GLYPH.WITHDRAWN aria-hidden="true" />}
      words={WITHDRAW_SHOWN.stamp.words}
    />
  );
}
