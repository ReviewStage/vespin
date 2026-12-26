import { BROWSER_LIVE_CLOSE_REASON } from "@repo/features/browser-live-wire";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  SPINNER_SIZE,
  Spinner,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { CLOUD_BROWSER_PHASE, type CloudBrowserView } from "./cloud-browser-live.js";
import { CLOUD_LIVE_CLASS } from "./cloud-live-surface.js";

export type CloudLiveNoticeWords =
  | { readonly waiting: true; readonly label: string }
  | { readonly waiting: false; readonly words: string };

interface CloudLiveNoticeProps {
  readonly notice: CloudLiveNoticeWords | undefined;
  readonly view: CloudBrowserView;
  readonly onWatchAgain: () => void;
}

export function CloudLiveNotice({
  notice,
  view,
  onWatchAgain,
}: CloudLiveNoticeProps): React.JSX.Element | null {
  if (notice === undefined) return null;

  if (notice.waiting) {
    return (
      <div className={CLOUD_LIVE_CLASS.NOTICE}>
        <Spinner delay label={notice.label} size={SPINNER_SIZE.REGION} />
      </div>
    );
  }

  const resumable =
    view.phase === CLOUD_BROWSER_PHASE.ENDED && view.ended === BROWSER_LIVE_CLOSE_REASON.IDLE;

  return (
    <div className={CLOUD_LIVE_CLASS.NOTICE}>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {notice.words}
      </Text>
      {resumable ? (
        <Button size={BUTTON_SIZE.COMPACT} variant={BUTTON_VARIANT.OUTLINE} onClick={onWatchAgain}>
          Watch again
        </Button>
      ) : null}
    </div>
  );
}
