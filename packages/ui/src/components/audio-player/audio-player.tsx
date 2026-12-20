import { isAudioType } from "@repo/features/conversation-picture-wire";
import { playheadText } from "@repo/features/time-format";
import { useEffect, useId, useRef, useState } from "react";
import { ExpandIcon, PauseIcon, PlayIcon } from "../../icons/lucide-glyphs.js";
import { useMediaPlace } from "../../media-place.js";
import { motionHeld } from "../../motion-timing.js";
import { notePictureOrigin } from "../../picture-expand.js";
import { usePlayingFrames } from "../../playing-frames.js";
import { WAVEFORM_FLOOR, waveformPeaks } from "../../waveform.js";
import { BUTTON_CORNERS, BUTTON_VARIANT, ICON_BUTTON_SIZE, IconButton } from "../button/button.js";
import { CARD_CORNER, CARD_ELEMENT, CARD_PADDING, Card } from "../card/card.js";
import {
  MEDIA_PILL,
  MEDIA_SPEEDS,
  mediaKey,
  NORMAL_SPEED,
  nextSpeed,
  SpeedButton,
  setSpeed,
  toggleOf,
} from "../media-controls/media-controls.js";
import { SLIDER_LENGTH, SLIDER_LOOK, Slider } from "../slider/slider.js";
import { Tooltip } from "../tooltip/hint.js";
import { dataUrlBytes, dataUrlMediaType, useBlobUrl } from "../video-player/video-player.js";

const AUDIO_LABEL = {
  CLIP: "Sound clip",
  PLAYER: "Sound clip player",
  PLAY: "Play",
  PAUSE: "Pause",
  SEEK: "Seek",
  EXPAND: "Expand",
} as const;

const BARS = 96;

const BAR = { WIDTH: 2, PITCH: 3 } as const;

const WAVEFORM_HEIGHT = 100;

const MS_PER_SECOND = 1_000;

const DECODE_RATE = 44_100;

const WAVEFORMS_KEPT = 16;

const FLAT: readonly number[] = Array.from({ length: BARS }, () => WAVEFORM_FLOOR);

export const AUDIO_PLAYER_PLACE = {
  INLINE: "inline",
  VIEWER: "viewer",
} as const;

export type AudioPlayerPlace = (typeof AUDIO_PLAYER_PLACE)[keyof typeof AUDIO_PLAYER_PLACE];

interface Playback {
  readonly playing: boolean;
  readonly at: number;
  readonly duration: number;
  readonly speed: number;
}

const waveforms = new Map<string, readonly number[]>();

function keepWaveform(dataUrl: string, peaks: readonly number[]): void {
  waveforms.delete(dataUrl);
  waveforms.set(dataUrl, peaks);
  const oldest = waveforms.keys().next().value;

  if (waveforms.size > WAVEFORMS_KEPT && oldest !== undefined) waveforms.delete(oldest);
}

export function isAudioDataUrl(dataUrl: string): boolean {
  return isAudioType(dataUrlMediaType(dataUrl));
}

async function decodedWaveform(dataUrl: string): Promise<readonly number[]> {
  const decoder = new OfflineAudioContext({
    numberOfChannels: 1,
    length: 1,
    sampleRate: DECODE_RATE,
  });

  const decoded = await decoder.decodeAudioData(dataUrlBytes(dataUrl).buffer);

  const channels = Array.from({ length: decoded.numberOfChannels }, (_, channel) =>
    decoded.getChannelData(channel),
  );

  return waveformPeaks(channels, BARS);
}

function useWaveform(dataUrl: string): readonly number[] | undefined {
  const [read, setRead] = useState(() => waveforms.get(dataUrl));
  useEffect(() => {
    const kept = waveforms.get(dataUrl);
    let current = true;
    setRead(kept);

    if (kept !== undefined) return;

    if (typeof OfflineAudioContext === "undefined") {
      setRead(FLAT);

      return;
    }

    decodedWaveform(dataUrl)
      .then((peaks) => {
        keepWaveform(dataUrl, peaks);

        if (current) setRead(peaks);
      })
      .catch(() => {
        if (current) setRead(FLAT);
      });

    return () => {
      current = false;
    };
  }, [dataUrl]);

  return read;
}

function PlayerButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Tooltip label={label} fixedCopy>
      <IconButton icon={icon} label={label} variant={BUTTON_VARIANT.QUIET} onClick={onPress} />
    </Tooltip>
  );
}

function PlayButton({
  playing,
  onPress,
}: {
  playing: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const label = playing ? AUDIO_LABEL.PAUSE : AUDIO_LABEL.PLAY;

  return (
    <Tooltip label={label} fixedCopy>
      <IconButton
        icon={playing ? <PauseIcon /> : <PlayIcon />}
        label={label}
        variant={BUTTON_VARIANT.INK}
        corners={BUTTON_CORNERS.ROUND}
        size={ICON_BUTTON_SIZE.LARGE}
        onClick={onPress}
      />
    </Tooltip>
  );
}

function clipTime(seconds: number): string {
  return playheadText(seconds * MS_PER_SECOND);
}

function HoverTime({ at, duration }: { at: number; duration: number }): React.JSX.Element {
  const side = at < 0.5 ? "left-ui-4" : "right-ui-4";

  return (
    <span
      className="ui-audio-player-hover pointer-events-none absolute inset-y-0 hidden [@media(hover:hover)]:block"
      style={{ left: `${String(at * 100)}%` }}
      aria-hidden="true"
    >
      <span className="absolute inset-y-0 left-0 w-px -translate-x-1/2 bg-accent-fill" />
      <span className={`absolute top-1/2 -translate-y-1/2 ${side} ${MEDIA_PILL}`}>
        {clipTime(at * duration)}
      </span>
    </span>
  );
}

function Waveform({
  peaks,
  played,
}: {
  peaks: readonly number[] | undefined;
  played: number;
}): React.JSX.Element {
  const shown = peaks ?? FLAT;
  const reach = useId();
  const width = shown.length * BAR.PITCH;

  const bars = shown.map((peak, at) => {
    const height = peak * WAVEFORM_HEIGHT;

    return (
      <rect
        key={at}
        x={at * BAR.PITCH}
        y={(WAVEFORM_HEIGHT - height) / 2}
        width={BAR.WIDTH}
        height={height}
      />
    );
  });

  return (
    <svg
      className="ui-audio-player-waveform block size-full"
      viewBox={`0 0 ${String(width)} ${String(WAVEFORM_HEIGHT)}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <clipPath id={reach}>
        <rect x={0} y={0} width={played * width} height={WAVEFORM_HEIGHT} />
      </clipPath>
      <g className="fill-border-strong">{bars}</g>
      <g className="fill-foreground" clipPath={`url(#${reach})`}>
        {bars}
      </g>
    </svg>
  );
}

export function AudioPlayer({
  dataUrl,
  label,
  place = AUDIO_PLAYER_PLACE.INLINE,
  onExpand,
}: {
  dataUrl: string;
  label: string;
  place?: AudioPlayerPlace | undefined;
  onExpand?: (() => void) | undefined;
}): React.JSX.Element {
  const url = useBlobUrl(dataUrl);
  const peaks = useWaveform(dataUrl);
  const audio = useRef<HTMLAudioElement>(null);
  const frame = useRef<HTMLSpanElement>(null);

  const [playback, setPlayback] = useState<Playback>({
    playing: false,
    at: 0,
    duration: 0,
    speed: NORMAL_SPEED,
  });

  const [hover, setHover] = useState<number>();
  const viewer = place === AUDIO_PLAYER_PLACE.VIEWER;
  const [starts] = useState(() => viewer && !motionHeld());
  const kept = useMediaPlace(dataUrl);

  const read = (shown: HTMLAudioElement, moved = true) => {
    const duration = Number.isFinite(shown.duration) ? shown.duration : 0;

    setPlayback({
      playing: !shown.paused,
      at: Math.min(shown.currentTime, duration),
      duration,
      speed: shown.playbackRate,
    });

    if (moved) kept.keep(shown);
    else kept.keepSpeed(shown);
  };

  const resume = (shown: HTMLAudioElement) => {
    kept.resume(shown);
    read(shown);
  };

  usePlayingFrames(playback.playing, () => {
    if (audio.current !== null) read(audio.current);
  });

  const time = `${clipTime(playback.at)} / ${clipTime(playback.duration)}`;
  const played = playback.duration === 0 ? 0 : playback.at / playback.duration;

  const expand =
    onExpand === undefined || viewer
      ? undefined
      : () => {
          audio.current?.pause();

          if (frame.current !== null) notePictureOrigin(frame.current);
          onExpand();
        };

  const follow = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    const box = event.currentTarget.getBoundingClientRect();
    setHover(
      box.width === 0
        ? undefined
        : Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
    );
  };

  const play = <PlayButton playing={playback.playing} onPress={() => toggleOf(audio.current)} />;

  const speed = (
    <SpeedButton
      speed={playback.speed}
      variant={BUTTON_VARIANT.SUBTLE}
      onPress={() => setSpeed(audio.current, nextSpeed(MEDIA_SPEEDS.CLIP, playback.speed))}
    />
  );

  const shownTime = (
    <span className="ui-audio-player-time flex-none text-caption text-muted-foreground tabular-nums">
      {time}
    </span>
  );

  const scrubber = (
    <span
      className={`ui-audio-player-scrubber relative block min-w-0 ${viewer ? "h-audio-player-viewer w-full" : "h-ui-32 flex-1"}`}
      onPointerMove={follow}
      onPointerLeave={() => setHover(undefined)}
    >
      <Waveform peaks={peaks} played={played} />
      <Slider
        label={AUDIO_LABEL.SEEK}
        value={playback.at}
        max={playback.duration}
        step={0.1}
        length={SLIDER_LENGTH.FILL}
        look={SLIDER_LOOK.BARE}
        valueText={time}
        onChange={(at) => {
          if (audio.current !== null) audio.current.currentTime = at;
        }}
      />
      {hover === undefined || playback.duration === 0 ? null : (
        <HoverTime at={hover} duration={playback.duration} />
      )}
    </span>
  );

  const player = (
    // biome-ignore lint/a11y/useSemanticElements: a player holds a clip and its controls, not a form's controls, so it is no `<fieldset>`.
    <span
      ref={frame}
      className={`ui-audio-player-frame flex w-full focus:outline-none ${viewer ? "flex-col gap-ui-16" : "items-center gap-ui-8 p-ui-6"}`}
      data-playing={playback.playing}
      tabIndex={-1}
      role="group"
      aria-label={label === "" ? AUDIO_LABEL.PLAYER : `${AUDIO_LABEL.CLIP}: ${label}`}
      onKeyDownCapture={(event) => mediaKey(event, audio.current, MEDIA_SPEEDS.CLIP)}
    >
      {/* biome-ignore lint/a11y/useMediaCaption: an agent's sound clip has no captions to carry. */}
      <audio
        ref={audio}
        src={url}
        autoPlay={starts}
        preload={viewer ? "auto" : "metadata"}
        onLoadedMetadata={(event) => {
          kept.forget();
          resume(event.currentTarget);
        }}
        onDurationChange={(event) => resume(event.currentTarget)}
        onTimeUpdate={(event) => read(event.currentTarget)}
        onPlay={(event) => {
          kept.rejoin(event.currentTarget);
          read(event.currentTarget);
        }}
        onPause={(event) => read(event.currentTarget)}
        onEnded={(event) => read(event.currentTarget)}
        onRateChange={(event) => read(event.currentTarget, false)}
        onEmptied={kept.forget}
      />
      {viewer ? (
        <>
          {scrubber}
          <span className="ui-audio-player-controls grid w-full grid-cols-[1fr_auto_1fr] items-center gap-ui-16">
            <span aria-hidden="true" />
            {play}
            <span className="flex items-center gap-ui-16 justify-self-start">
              {shownTime}
              {speed}
            </span>
          </span>
        </>
      ) : (
        <>
          {play}
          {shownTime}
          {scrubber}
          {speed}
          {expand === undefined ? null : (
            <PlayerButton label={AUDIO_LABEL.EXPAND} icon={<ExpandIcon />} onPress={expand} />
          )}
        </>
      )}
    </span>
  );

  if (viewer) {
    return (
      <span className="ui-audio-player block w-full" data-place={place}>
        {player}
      </span>
    );
  }

  return (
    <Card
      as={CARD_ELEMENT.SPAN}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.NONE}
      className="ui-audio-player block w-audio-player max-w-full"
      data-place={place}
    >
      {player}
    </Card>
  );
}
