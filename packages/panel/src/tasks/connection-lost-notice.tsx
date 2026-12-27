import { connectionLostCaption, connectionLostWords } from "@repo/features/agent-notice-words";
import { BANNER_GLYPH, NoticeCard, STATUS_TONE, useMinute } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { ConnectionLostNotice as Notice } from "@repo/wire/ui-messages";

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
