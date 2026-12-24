import type { AgentSummary } from "@repo/features/agent-wire";
import { BANNER_LOOK, Banner, BUTTON_SIZE, BUTTON_VARIANT, Button, STATUS_TONE } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { OnMachine } from "./transcript-blocks.js";

const UNNAMED_DEVICE = "Mac";

export function DeviceHoldDock({
  mac,
  onCancel,
}: {
  mac: AgentSummary["mac"];
  onCancel: (() => Promise<boolean>) | undefined;
}): React.JSX.Element {
  const machine =
    mac?.deviceId === undefined ? (
      mac?.name || UNNAMED_DEVICE
    ) : (
      <OnMachine machine={{ id: mac.deviceId, name: mac.name }} />
    );

  return (
    <div className={`device-hold-dock ${COMPOSER_DOCK_CLASS}`}>
      <Banner
        look={BANNER_LOOK.INSET}
        tone={STATUS_TONE.ATTENTION}
        glyph={<GLYPH.OFFLINE />}
        actions={
          onCancel === undefined ? undefined : (
            <Button
              size={BUTTON_SIZE.COMPACT}
              variant={BUTTON_VARIANT.QUIET}
              onClick={() => void onCancel()}
            >
              Cancel
            </Button>
          )
        }
      >
        Waiting for <ReplayPrivate>{machine}</ReplayPrivate> to come online — your message will run
        automatically when it reconnects
      </Banner>
    </div>
  );
}
