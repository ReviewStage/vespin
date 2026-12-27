import { useState } from "react";
import { motionHeld } from "../../motion-timing.js";
import {
  AudioPlayer,
  AudioPlayerControlBar,
  AudioPlayerDurationDisplay,
  AudioPlayerElement,
  AudioPlayerExpandButton,
  AudioPlayerMuteButton,
  AudioPlayerPlayButton,
  AudioPlayerSeekBackwardButton,
  AudioPlayerSeekForwardButton,
  AudioPlayerSpeedButton,
  AudioPlayerTimeDisplay,
  AudioPlayerTimeRange,
} from "./audio-player.js";

const WHERE_WIDE = "hidden flex-none items-stretch @min-[400px]/audio-player:flex";

const WHERE_SEEKS_FIT = "hidden flex-none items-stretch @min-[320px]/audio-player:flex";

export function InlineSoundClip({
  dataUrl,
  label,
  onExpand,
}: {
  dataUrl: string;
  label: string;
  onExpand?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <span className="block w-audio-player max-w-full">
      <AudioPlayer dataUrl={dataUrl} label={label}>
        <AudioPlayerElement />
        <AudioPlayerControlBar>
          <AudioPlayerPlayButton />
          <span className={WHERE_WIDE}>
            <AudioPlayerSeekBackwardButton />
            <AudioPlayerSeekForwardButton />
          </span>
          <AudioPlayerTimeDisplay />
          <AudioPlayerTimeRange />
          <span className={WHERE_WIDE}>
            <AudioPlayerDurationDisplay />
          </span>
          <AudioPlayerMuteButton />
          <AudioPlayerSpeedButton />
          {onExpand === undefined ? null : <AudioPlayerExpandButton onExpand={onExpand} />}
        </AudioPlayerControlBar>
      </AudioPlayer>
    </span>
  );
}

export function ViewerSoundClip({
  dataUrl,
  label,
}: {
  dataUrl: string;
  label: string;
}): React.JSX.Element {
  const [starts] = useState(() => !motionHeld());

  return (
    <AudioPlayer dataUrl={dataUrl} label={label}>
      <AudioPlayerElement autoPlay={starts} preload="auto" />
      <AudioPlayerTimeRange tall />
      <span className="mx-auto max-w-full">
        <AudioPlayerControlBar>
          <AudioPlayerPlayButton />
          <span className={WHERE_SEEKS_FIT}>
            <AudioPlayerSeekBackwardButton />
            <AudioPlayerSeekForwardButton />
          </span>
          <AudioPlayerTimeDisplay />
          <AudioPlayerDurationDisplay />
          <AudioPlayerMuteButton />
          <AudioPlayerSpeedButton />
        </AudioPlayerControlBar>
      </span>
    </AudioPlayer>
  );
}
