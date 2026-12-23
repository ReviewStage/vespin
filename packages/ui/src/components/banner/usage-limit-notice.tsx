import {
  RESET_CREDIT_WORDS,
  usageLimitNext,
  usageLimitTitle,
} from "@repo/features/usage-limit-words";
import type { UsageLimitNotice as Notice } from "@repo/wire/ui-messages";
import { GLYPH } from "../../icons/icons.js";
import { STATUS_TONE } from "../../status-tone.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import { GLYPH_INK } from "../glyph-slot/glyph-slot.js";
import { NOTE_LINE_LOOK, NoteLine } from "../note-line/note-line.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { BANNER_GLYPH, BANNER_LOOK, Banner } from "./banner.js";

export const USAGE_LIMIT_NOTICE_LOOK = { FULL: "full", TITLE: "title" } as const;

export type UsageLimitNoticeLook =
  (typeof USAGE_LIMIT_NOTICE_LOOK)[keyof typeof USAGE_LIMIT_NOTICE_LOOK];

export interface UsageLimitReset {
  readonly use: () => void;
  readonly busy: boolean;
}

export function UsageLimitNotice({
  notice,
  look = USAGE_LIMIT_NOTICE_LOOK.FULL,
  reset,
}: {
  notice: Notice;
  look?: UsageLimitNoticeLook | undefined;
  reset?: UsageLimitReset | undefined;
}): React.JSX.Element {
  if (notice.moved !== undefined) {
    return (
      <NoteLine
        look={NOTE_LINE_LOOK.STEP}
        glyph={<GLYPH.CARRY_ON />}
        glyphInk={GLYPH_INK.ATTENTION}
        data-usage-limit-moved=""
      >
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION}>
          {usageLimitTitle(notice)}.{" "}
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {usageLimitNext(notice)}
          </Text>
        </Text>
      </NoteLine>
    );
  }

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
      {look === USAGE_LIMIT_NOTICE_LOOK.TITLE ? null : (
        <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {usageLimitNext(notice)}
        </Text>
      )}
    </Banner>
  );
}
