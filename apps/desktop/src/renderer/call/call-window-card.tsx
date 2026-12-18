import { VOICE_CALL_PRESS, type VoiceCallPress } from "@repo/features/voice-wire";
import { ACT_KIND } from "@repo/host/acts";
import { tellAct } from "@repo/panel/act";
import { type CallCardPresses, callCardOf } from "@repo/panel/call/call-card-of";
import { callShareOfStanding } from "@repo/panel/call/call-share-of";
import { selectVoiceCall, useAppStateSlice } from "@repo/panel/use-app-state";
import { CALL_CARD_SURFACE, CallCard } from "@repo/ui";

function press(sent: VoiceCallPress): void {
  tellAct(ACT_KIND.VOICE_CALL_PRESS, { press: sent });
}

const PRESSES: CallCardPresses = {
  setMicrophoneMuted: (muted) => press({ press: VOICE_CALL_PRESS.MICROPHONE, muted }),
  setSpeakerMuted: (muted) => press({ press: VOICE_CALL_PRESS.SPEAKER, muted }),
  end: () => press({ press: VOICE_CALL_PRESS.END }),
  open: () => press({ press: VOICE_CALL_PRESS.OPEN }),
};

const stopSharing = (): void => press({ press: VOICE_CALL_PRESS.STOP_SHARING });

export function CallWindowCard(): React.JSX.Element | null {
  const call = useAppStateSlice(selectVoiceCall);

  if (call === undefined || call === null) return null;

  return (
    <CallCard
      {...callCardOf(call, PRESSES)}
      share={callShareOfStanding(call.share, stopSharing)}
      surface={CALL_CARD_SURFACE.WINDOW}
    />
  );
}
