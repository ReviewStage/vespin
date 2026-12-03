import {
  LIVE_MARK,
  LIVE_MARK_WORDS,
  type LiveMark,
  selectLiveMark,
} from "@repo/host/app-state-reads";
import { ANNOUNCE, BANNER_LOOK, Banner, STATUS_TONE, Tooltip, useAnnounce } from "@repo/ui";
import { RefreshCwIcon, WifiOffIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { appStateQuery } from "../use-app-state.js";

const LIVE_MARK_GLYPH = {
  [LIVE_MARK.MAC_OFFLINE]: WifiOffIcon,
  [LIVE_MARK.SERVICE_OFFLINE]: WifiOffIcon,
  [LIVE_MARK.CATCHING_UP]: RefreshCwIcon,
} as const satisfies Record<LiveMark, typeof WifiOffIcon>;

export function OfflineMark(): React.JSX.Element | null {
  const mark = useQuery({ ...appStateQuery, select: selectLiveMark }).data;
  useAnnounce(ANNOUNCE.POLITE, mark === undefined ? "" : LIVE_MARK_WORDS[mark].word);
  const shown = useDisclosure(mark !== undefined);
  const last = useRef(mark);

  if (mark !== undefined) last.current = mark;
  const drawn = mark ?? last.current;

  if (!shown.mounted || drawn === undefined) return null;
  const { word, hint } = LIVE_MARK_WORDS[drawn];
  const Icon = LIVE_MARK_GLYPH[drawn];

  return (
    <Tooltip label={hint}>
      <span
        ref={shown.ref}
        data-leaving={shown.leaving ? "true" : undefined}
        inert={shown.leaving}
        className="offline-mark inline-flex h-offline-mark flex-none animate-offline-arrive data-[leaving=true]:animate-leave items-center gap-tight-gap self-center whitespace-nowrap rounded-ui-full bg-attention-tint px-row-inset text-caption-inline font-ui-semibold text-attention [&_svg]:size-offline-glyph"
        role="img"
        aria-label={word}
      >
        <Icon aria-hidden="true" />
        <span className="offline-mark-word">
          <ReplayUnmask>{word}</ReplayUnmask>
        </span>
      </span>
    </Tooltip>
  );
}

export function OfflineStrip(): React.JSX.Element | null {
  const mark = useQuery({ ...appStateQuery, select: selectLiveMark }).data;

  if (mark === undefined) return null;
  const { hint } = LIVE_MARK_WORDS[mark];
  const Icon = LIVE_MARK_GLYPH[mark];

  return (
    <Banner
      look={BANNER_LOOK.STRIP}
      tone={STATUS_TONE.ATTENTION}
      glyph={<Icon aria-hidden="true" />}
    >
      {hint}
    </Banner>
  );
}
