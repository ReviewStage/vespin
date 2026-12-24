import {
  RESET_CREDIT_WORDS,
  usageLimitLine,
  usageLimitTitle,
} from "@repo/features/usage-limit-words";
import type { UsageLimitNotice as Notice } from "@repo/wire/ui-messages";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { GLYPH } from "../../icons/icons.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { CHAT_RUN, CHAT_SIDE, ChatBubble } from "../message/chat-bubble.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TEXT_BUTTON_LINES, TextButton } from "../text-button/text-button.js";
import { useMinute } from "../time/time-clock.js";
import { Tooltip } from "../tooltip/hint.js";

export interface UsageLimitReset {
  readonly use: () => void;
  readonly busy: boolean;
}

export function UsageLimitNotice({
  notice,
  reset,
}: {
  notice: Notice;
  reset?: UsageLimitReset | undefined;
}): React.JSX.Element {
  const { said, next, names } = usageLimitLine(notice, useMinute());

  return (
    <div className="flex min-h-control items-center gap-ui-12 ps-ui-4" data-usage-limit="">
      <div className="flex min-w-0 items-start gap-icon-gap text-caption">
        <span className="flex h-lh items-center">
          <GlyphSlot
            size={ICON_SIZE.MEDIUM}
            ink={notice.moved === undefined ? GLYPH_INK.ATTENTION : GLYPH_INK.MUTED}
          >
            <GLYPH.TIME />
          </GlyphSlot>
        </span>
        <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          <Tooltip label={names}>
            <span>{`${said} ${next}`}</span>
          </Tooltip>
          {reset === undefined ? null : (
            <>
              {" "}
              {reset.busy ? (
                RESET_CREDIT_WORDS.RUNNING
              ) : (
                <span className="text-foreground">
                  <TextButton lines={TEXT_BUTTON_LINES.WHOLE} onClick={reset.use}>
                    {RESET_CREDIT_WORDS.VERB}
                  </TextButton>
                </span>
              )}
            </>
          )}
        </Text>
      </div>
      <span aria-hidden className="@container min-w-0 flex-1">
        <span className="hidden h-px bg-border @min-[1rem]:block" />
      </span>
    </div>
  );
}

export function WorkerUsageLimit({ notice }: { notice: Notice }): React.JSX.Element {
  return (
    <ChatBubble side={CHAT_SIDE.RECEIVED} run={CHAT_RUN.ALONE}>
      <span className="flex items-center gap-icon-gap" data-worker-usage-limit="">
        <GlyphSlot size={ICON_SIZE.MEDIUM} ink={GLYPH_INK.ATTENTION}>
          <GLYPH.TIME />
        </GlyphSlot>
        {usageLimitTitle(notice)}
      </span>
    </ChatBubble>
  );
}
