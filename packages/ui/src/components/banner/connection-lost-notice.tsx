import { connectionLostCaption, connectionLostWords } from "@repo/features/agent-notice-words";
import type { ConnectionLostNotice as Notice } from "@repo/wire/ui-messages";
import { GLYPH } from "../../icons/icons.js";
import { STATUS_TONE } from "../../status-tone.js";
import { useMinute } from "../time/time-clock.js";
import { BANNER_GLYPH } from "./banner.js";
import { NoticeCard } from "./notice-card.js";

export function ConnectionLostNotice({ notice }: { notice: Notice }): React.JSX.Element {
  return (
    <NoticeCard
      tone={notice.restoredAt === null ? STATUS_TONE.WORKING : STATUS_TONE.NEUTRAL}
      glyph={<GLYPH.CONNECTION_LOST />}
      glyphLook={BANNER_GLYPH.MARK}
      title={connectionLostWords(notice)}
      line={connectionLostCaption(notice, useMinute())}
    />
  );
}
