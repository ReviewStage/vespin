import { ReplayPrivate } from "../../session-replay-marks.js";
import { PAGE_THUMB_FIT, PAGE_THUMB_SIZE, PageThumb } from "../page-thumb/page-thumb.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { CALL_SHARE_STATE, type CallShare } from "./call-controls.js";

const UNNAMED_SOURCE = "your screen";

const STRIP = "ui-call-share-strip flex min-w-0 items-center gap-ui-8 pb-ui-8 animate-arrive";

const STRIP_WORDS = "flex min-w-0 flex-1 flex-col";

export function CallShareStrip({
  share,
}: {
  share: CallShare | undefined;
}): React.JSX.Element | null {
  if (share?.state !== CALL_SHARE_STATE.SHARING) return null;

  return (
    <ReplayPrivate>
      <div className={STRIP}>
        <PageThumb
          size={PAGE_THUMB_SIZE.ROW}
          fit={PAGE_THUMB_FIT.CONTAIN}
          stream={share.source.preview}
        />
        <span className={STRIP_WORDS}>
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL} truncate>
            {`Sharing ${share.source.name ?? UNNAMED_SOURCE}`}
          </Text>
        </span>
      </div>
    </ReplayPrivate>
  );
}
