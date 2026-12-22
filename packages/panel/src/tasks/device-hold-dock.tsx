import { BANNER_LOOK, Banner, BUTTON_SIZE, BUTTON_VARIANT, Button, STATUS_TONE } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";

const UNNAMED_DEVICE = "Mac";

export function DeviceHoldDock({
  deviceName,
  onCancel,
}: {
  deviceName: string | undefined;
  onCancel: () => Promise<boolean>;
}): React.JSX.Element {
  return (
    <div className={`device-hold-dock ${COMPOSER_DOCK_CLASS}`}>
      <Banner
        look={BANNER_LOOK.INSET}
        tone={STATUS_TONE.ATTENTION}
        glyph={<GLYPH.OFFLINE />}
        actions={
          <Button
            size={BUTTON_SIZE.COMPACT}
            variant={BUTTON_VARIANT.QUIET}
            onClick={() => void onCancel()}
          >
            Cancel
          </Button>
        }
      >
        Waiting for <ReplayMask>{deviceName || UNNAMED_DEVICE}</ReplayMask> to come online — your
        message will run automatically when it reconnects
      </Banner>
    </div>
  );
}
