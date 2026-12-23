import {
  RESET_CREDIT_WORDS,
  usageLimitNext,
  usageLimitTitle,
} from "@repo/features/usage-limit-words";
import type { UsageLimitNotice as Notice } from "@repo/wire/ui-messages";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { GLYPH } from "../../icons/icons.js";
import { STATUS_TONE } from "../../status-tone.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { CHAT_RUN, CHAT_SIDE, ChatBubble } from "../message/chat-bubble.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { BANNER_GLYPH, BANNER_LOOK, Banner } from "./banner.js";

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
  return (
    <Banner
      look={BANNER_LOOK.CARD}
      tone={STATUS_TONE.ATTENTION}
      glyph={<GLYPH.TIME />}
      glyphLook={BANNER_GLYPH.MARK}
      actions={
        reset === undefined ? undefined : (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            busy={reset.busy}
            busyLabel={RESET_CREDIT_WORDS.RUNNING}
            onClick={reset.use}
          >
            {RESET_CREDIT_WORDS.VERB}
          </Button>
        )
      }
    >
      <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.LABEL}>
        {usageLimitTitle(notice)}
      </Text>
      <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {usageLimitNext(notice)}
      </Text>
    </Banner>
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
