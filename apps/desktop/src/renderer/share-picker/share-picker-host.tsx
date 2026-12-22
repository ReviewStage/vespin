import { type SharePickerOffer, VOICE_CALL_STAGE } from "@repo/features/voice-wire";
import { ACT_KIND } from "@repo/host/acts";
import { tellAct } from "@repo/panel/act";
import { appBridge } from "@repo/panel/app-bridge";
import { selectVoiceCall, useAppStateSlice } from "@repo/panel/use-app-state";
import { SharePicker } from "@repo/ui";
import { useEffect, useState } from "react";

interface HeldOffer {
  readonly offer: SharePickerOffer;
  readonly open: boolean;
}

export function SharePickerHost(): React.JSX.Element | null {
  const [held, setHeld] = useState<HeldOffer | undefined>(undefined);
  const call = useAppStateSlice(selectVoiceCall);
  const live = call?.stage === VOICE_CALL_STAGE.LIVE;

  useEffect(() => appBridge().onSharePicker((offer) => setHeld({ offer, open: true })), []);

  useEffect(() => {
    if (!live) setHeld(undefined);
  }, [live]);

  if (held === undefined) return null;
  const { offer } = held;
  const sources = offer.sources.map((source) => ({ ...source, thumbnail: source.thumbnail }));

  const answer = (sourceId: string | null) => {
    setHeld({ offer, open: false });
    tellAct(ACT_KIND.WINDOW_SHARE_PICK, { pickId: offer.pickId, sourceId });
  };

  return (
    <SharePicker
      key={offer.pickId}
      open={held.open && live}
      agentName={offer.agentName}
      sources={sources}
      onShare={(source) => answer(source.id)}
      onCancel={() => answer(null)}
    />
  );
}
