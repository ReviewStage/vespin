import {
  SHARE_PICK_SOURCE_KIND,
  type SharePickerOffer,
  type SharePickSource,
  type SharePickSourceKind,
  VOICE_CALL_STAGE,
} from "@repo/features/voice-wire";
import { ACT_KIND } from "@repo/host/acts";
import { tellAct } from "@repo/panel/act";
import { appBridge } from "@repo/panel/app-bridge";
import { selectVoiceCall, useAppStateSlice } from "@repo/panel/use-app-state";
import { SHARE_SOURCE_KIND, SharePicker, type ShareSource, type ShareSourceKind } from "@repo/ui";
import { useEffect, useMemo, useState } from "react";
import { keepSharedWindowName } from "./shared-window-name";

const SOURCE_KIND_DRAWN = {
  [SHARE_PICK_SOURCE_KIND.WINDOW]: SHARE_SOURCE_KIND.WINDOW,
  [SHARE_PICK_SOURCE_KIND.DISPLAY]: SHARE_SOURCE_KIND.DISPLAY,
} as const satisfies Record<SharePickSourceKind, ShareSourceKind>;

function drawnSource(source: SharePickSource): ShareSource {
  return {
    id: source.id,
    kind: SOURCE_KIND_DRAWN[source.kind],
    name: source.name,
    thumbnail: source.thumbnail,
    icon: source.icon,
  };
}

interface HeldOffer {
  readonly offer: SharePickerOffer;
  readonly open: boolean;
}

export function SharePickerHost(): React.JSX.Element | null {
  const [held, setHeld] = useState<HeldOffer | undefined>(undefined);
  const call = useAppStateSlice(selectVoiceCall);
  const live = call?.stage === VOICE_CALL_STAGE.LIVE;

  useEffect(() => appBridge().onSharePicker((offer) => setHeld({ offer, open: true })), []);

  const sources = useMemo(() => held?.offer.sources.map(drawnSource), [held?.offer]);

  if (held === undefined) return null;
  const { offer } = held;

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
      onShare={(source) => {
        keepSharedWindowName(source.kind === SHARE_SOURCE_KIND.WINDOW ? source.name : undefined);
        answer(source.id);
      }}
      onCancel={() => answer(null)}
    />
  );
}
