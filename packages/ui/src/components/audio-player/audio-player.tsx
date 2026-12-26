import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  ExpandIcon,
  FastForwardIcon,
  PauseIcon,
  PlayIcon,
  RewindIcon,
  SpeakerIcon,
  SpeakerOffIcon,
} from "../../icons/lucide-glyphs.js";
import { useMediaPlace } from "../../media-place.js";
import { notePictureOrigin } from "../../picture-expand.js";
import { usePlayingFrames } from "../../playing-frames.js";
import { WAVEFORM_FLOOR, waveformPeaks } from "../../waveform.js";
import { BUTTON_VARIANT, IconButton } from "../button/button.js";
import { CARD_CORNER, CARD_ELEMENT, CARD_PADDING, Card } from "../card/card.js";
import {
  MEDIA_PILL,
  MEDIA_SPEEDS,
  mediaKey,
  NORMAL_SPEED,
  nextSpeed,
  SpeedButton,
  seekBy,
  setSpeed,
  toggleOf,
} from "../media-controls/media-controls.js";
import { playheadText } from "../media-controls/playhead-text.js";
import { SLIDER_LENGTH, SLIDER_LOOK, Slider } from "../slider/slider.js";
import { Tooltip } from "../tooltip/hint.js";
import { dataUrlBytes, useBlobUrl } from "../video-player/video-player.js";

const AUDIO_LABEL = {
  CLIP: "Sound clip",
  PLAYER: "Sound clip player",
  PLAY: "Play",
  PAUSE: "Pause",
  BACKWARD: "Back 10 seconds",
  FORWARD: "Forward 10 seconds",
  SEEK: "Seek",
  MUTE: "Mute",
  UNMUTE: "Unmute",
  EXPAND: "Expand",
} as const;

const SEEK_OFFSET_S = 10;

const BARS = 96;

const BAR = { WIDTH: 2, PITCH: 3 } as const;

const WAVEFORM_HEIGHT = 100;

const MS_PER_SECOND = 1_000;

const DECODE_RATE = 44_100;

const WAVEFORMS_KEPT = 16;

const FLAT: readonly number[] = Array.from({ length: BARS }, () => WAVEFORM_FLOOR);

interface Playback {
  readonly playing: boolean;
  readonly at: number;
  readonly duration: number;
  readonly speed: number;
}

interface Player {
  readonly dataUrl: string;
  readonly audio: React.RefObject<HTMLAudioElement | null>;
  readonly frame: React.RefObject<HTMLSpanElement | null>;
  readonly playback: Playback;
  readonly muted: boolean;
  readonly setMuted: (muted: boolean) => void;
  readonly read: (shown: HTMLAudioElement, moved?: boolean) => void;
  readonly kept: ReturnType<typeof useMediaPlace>;
}

const PlayerContext = createContext<Player | undefined>(undefined);

function usePlayer(): Player {
  const player = useContext(PlayerContext);

  if (player === undefined)
    throw new Error("An audio player's part stands outside its AudioPlayer");

  return player;
}

let soundOff = false;

const waveforms = new Map<string, readonly number[]>();

function keepWaveform(dataUrl: string, peaks: readonly number[]): void {
  waveforms.delete(dataUrl);
  waveforms.set(dataUrl, peaks);
  const oldest = waveforms.keys().next().value;

  if (waveforms.size > WAVEFORMS_KEPT && oldest !== undefined) waveforms.delete(oldest);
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
  children,
}: {
  dataUrl: string;
  label: string;
  children: ReactNode;
}): React.JSX.Element {
  const audio = useRef<HTMLAudioElement>(null);
  const frame = useRef<HTMLSpanElement>(null);

  const [playback, setPlayback] = useState<Playback>({
    playing: false,
    at: 0,
    duration: 0,
    speed: NORMAL_SPEED,
  });

  const [muted, setMuted] = useState(soundOff);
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

  usePlayingFrames(playback.playing, () => {
    if (audio.current !== null) read(audio.current);
  });

  return (
    <PlayerContext value={{ dataUrl, audio, frame, playback, muted, setMuted, read, kept }}>
      {/* biome-ignore lint/a11y/useSemanticElements: a player holds a clip and its controls, not a form's controls, so it is no `<fieldset>`. */}
      <span
        ref={frame}
        className="ui-audio-player @container/audio-player flex w-full flex-col gap-ui-16 focus:outline-none"
        data-playing={playback.playing}
        tabIndex={-1}
        role="group"
        aria-label={label === "" ? AUDIO_LABEL.PLAYER : `${AUDIO_LABEL.CLIP}: ${label}`}
        onKeyDownCapture={(event) => mediaKey(event, audio.current, MEDIA_SPEEDS.CLIP)}
      >
        {children}
      </span>
    </PlayerContext>
  );
}

export function AudioPlayerElement({
  autoPlay = false,
  preload = "metadata",
}: {
  autoPlay?: boolean | undefined;
  preload?: "auto" | "metadata" | undefined;
}): React.JSX.Element {
  const { dataUrl, audio, muted, read, kept } = usePlayer();
  const url = useBlobUrl(dataUrl);

  const resume = (shown: HTMLAudioElement) => {
    kept.resume(shown);
    read(shown);
  };

  return (
    <audio
      ref={audio}
      src={url}
      autoPlay={autoPlay}
      muted={muted}
      preload={preload}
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
  );
}

export function AudioPlayerControlBar({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Card
      as={CARD_ELEMENT.SPAN}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
      className="ui-audio-player-control-bar flex w-full items-stretch [&_.ui-button]:h-auto [&_.ui-button]:min-h-control [&_.ui-button]:rounded-none [&_.ui-button]:border-0 [&_.ui-button]:border-s [&_.ui-button]:border-border [&>.ui-button:first-child]:border-s-0"
    >
      {children}
    </Card>
  );
}

function PlayerButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: ReactNode;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Tooltip label={label} fixedCopy>
      <IconButton icon={icon} label={label} variant={BUTTON_VARIANT.QUIET} onClick={onPress} />
    </Tooltip>
  );
}

export function AudioPlayerPlayButton(): React.JSX.Element {
  const { audio, playback } = usePlayer();

  return (
    <PlayerButton
      label={playback.playing ? AUDIO_LABEL.PAUSE : AUDIO_LABEL.PLAY}
      icon={playback.playing ? <PauseIcon /> : <PlayIcon />}
      onPress={() => toggleOf(audio.current)}
    />
  );
}

export function AudioPlayerSeekBackwardButton(): React.JSX.Element {
  const { audio } = usePlayer();

  return (
    <PlayerButton
      label={AUDIO_LABEL.BACKWARD}
      icon={<RewindIcon />}
      onPress={() => seekBy(audio.current, -SEEK_OFFSET_S)}
    />
  );
}

export function AudioPlayerSeekForwardButton(): React.JSX.Element {
  const { audio } = usePlayer();

  return (
    <PlayerButton
      label={AUDIO_LABEL.FORWARD}
      icon={<FastForwardIcon />}
      onPress={() => seekBy(audio.current, SEEK_OFFSET_S)}
    />
  );
}

function PlayerTime({ seconds }: { seconds: number }): React.JSX.Element {
  return (
    <span className="ui-audio-player-time flex flex-none items-center border-s border-border px-ui-8 text-caption text-muted-foreground tabular-nums">
      {clipTime(seconds)}
    </span>
  );
}

export function AudioPlayerTimeDisplay(): React.JSX.Element {
  return <PlayerTime seconds={usePlayer().playback.at} />;
}

export function AudioPlayerDurationDisplay(): React.JSX.Element {
  return <PlayerTime seconds={usePlayer().playback.duration} />;
}

export function AudioPlayerTimeRange({ tall = false }: { tall?: boolean }): React.JSX.Element {
  const { dataUrl, audio, playback } = usePlayer();
  const peaks = useWaveform(dataUrl);
  const [hover, setHover] = useState<number>();
  const played = playback.duration === 0 ? 0 : playback.at / playback.duration;

  const follow = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch") return;
    const box = event.currentTarget.getBoundingClientRect();
    setHover(
      box.width === 0
        ? undefined
        : Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
    );
  };

  return (
    <span
      className={`flex min-w-0 items-center ${tall ? "w-full" : "flex-1 border-s border-border px-ui-8"}`}
    >
      <span
        className={`ui-audio-player-scrubber relative block min-w-0 flex-1 ${tall ? "h-audio-player-viewer" : "h-ui-24"}`}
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
          valueText={`${clipTime(playback.at)} / ${clipTime(playback.duration)}`}
          onChange={(at) => {
            if (audio.current !== null) audio.current.currentTime = at;
          }}
        />
        {hover === undefined || playback.duration === 0 ? null : (
          <HoverTime at={hover} duration={playback.duration} />
        )}
      </span>
    </span>
  );
}

export function AudioPlayerMuteButton(): React.JSX.Element {
  const { muted, setMuted } = usePlayer();

  return (
    <PlayerButton
      label={muted ? AUDIO_LABEL.UNMUTE : AUDIO_LABEL.MUTE}
      icon={muted ? <SpeakerOffIcon /> : <SpeakerIcon />}
      onPress={() => {
        soundOff = !muted;
        setMuted(soundOff);
      }}
    />
  );
}

export function AudioPlayerSpeedButton(): React.JSX.Element {
  const { audio, playback } = usePlayer();

  return (
    <SpeedButton
      speed={playback.speed}
      variant={BUTTON_VARIANT.QUIET}
      onPress={() => setSpeed(audio.current, nextSpeed(MEDIA_SPEEDS.CLIP, playback.speed))}
    />
  );
}

export function AudioPlayerExpandButton({ onExpand }: { onExpand: () => void }): React.JSX.Element {
  const { audio, frame } = usePlayer();

  return (
    <PlayerButton
      label={AUDIO_LABEL.EXPAND}
      icon={<ExpandIcon />}
      onPress={() => {
        audio.current?.pause();

        if (frame.current !== null) notePictureOrigin(frame.current);
        onExpand();
      }}
    />
  );
}
