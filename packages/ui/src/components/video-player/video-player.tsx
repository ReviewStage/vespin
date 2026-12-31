import {
  type Ref,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { cssCustomProperties } from "../../css.js";
import {
  ExitFullScreenIcon,
  ExpandIcon,
  FastForwardIcon,
  FullScreenIcon,
  NextFrameIcon,
  PauseIcon,
  PlayIcon,
  PreviousFrameIcon,
  RewindIcon,
  SpeakerIcon,
  SpeakerOffIcon,
} from "../../icons/lucide-glyphs.js";
import { useMediaPlace } from "../../media-place.js";
import { motionHeld } from "../../motion-timing.js";
import { notePictureOrigin } from "../../picture-expand.js";
import { usePlayingFrames } from "../../playing-frames.js";
import type { ShortcutKeys } from "../../shortcut-keys.js";
import { BUTTON_VARIANT, IconButton } from "../button/button.js";
import { CARD_CORNER, CARD_ELEMENT, CARD_PADDING, Card } from "../card/card.js";
import { EDGE_CLIP_ELEMENT, EDGE_CLIP_LAYOUT, EdgeClip } from "../edge-clip/edge-clip.js";
import {
  claimKey,
  endOf,
  keyElsewhere,
  MEDIA_KEY_ACT,
  MEDIA_PILL,
  type MediaKeyAct,
  mediaKey,
  modifiedKey,
  NORMAL_SPEED,
  SpeedMenu,
  setSpeed,
  speedText,
  toggleOf,
} from "../media-controls/media-controls.js";
import { playheadText } from "../media-controls/playhead-text.js";
import { useMenu } from "../menu/menu.js";
import { SLIDER_LENGTH, SLIDER_LOOK, Slider, type SliderSegment } from "../slider/slider.js";
import { SPINNER_INK, SPINNER_MEANS, SPINNER_SIZE, Spinner } from "../spinner/spinner.js";
import { Tooltip } from "../tooltip/hint.js";
import { chapterSegments, type RecordingChapterMark } from "./recording-marks.js";

const VIDEO_LABEL = {
  VIDEO: "Video",
  PLAYER: "Video player",
  LOADING: "Loading the video",
  PLAY: "Play",
  PAUSE: "Pause",
  MUTE: "Mute",
  UNMUTE: "Unmute",
  PREVIOUS_FRAME: "Previous frame",
  NEXT_FRAME: "Next frame",
  SEEK: "Seek",
  EXPAND: "Expand",
  FULL_SCREEN: "Full screen",
  EXIT_FULL_SCREEN: "Exit full screen",
} as const;

const LOADING_SIZE: VideoSize = { width: 640, height: 400 };

const MS_PER_SECOND = 1_000;

const FALLBACK_FRAME_S = 1 / 30;

const NS_PER_SECOND = 1_000_000_000;

const FRAME_S_BOUNDS = { MIN: 0.001, MAX: 1 } as const;

const WEBM_ID = {
  DEFAULT_DURATION: [0x23, 0xe3, 0x83],
  CLUSTER: [0x1f, 0x43, 0xb6, 0x75],
} as const;

const HEADER_BASE64_CHARS = 16_384;

const SOUND_HEAD_BASE64_CHARS = 262_144;

const FLASH_OUT = "ui-video-player-flash-out";

const FRAME_KEYS: ReadonlyMap<string, number> = new Map([
  [",", -1],
  [".", 1],
]);

function frameKeys(key: string): ShortcutKeys {
  return {
    glyphs: [key],
    worded: false,
    aria: key,
    matches: (event) => event.key === key && !modifiedKey(event),
  };
}

const FRAME_SHORTCUT = {
  PREVIOUS: frameKeys(","),
  NEXT: frameKeys("."),
} as const;

export const VIDEO_PLAYER_PLACE = {
  INLINE: "inline",
  VIEWER: "viewer",
} as const;

export type VideoPlayerPlace = (typeof VIDEO_PLAYER_PLACE)[keyof typeof VIDEO_PLAYER_PLACE];

export const VIDEO_PLAYER_SCRUBBER = {
  TRACK: "track",
  SEGMENTED: "segmented",
} as const;

export type VideoPlayerScrubber =
  (typeof VIDEO_PLAYER_SCRUBBER)[keyof typeof VIDEO_PLAYER_SCRUBBER];

export interface VideoPlayerHandle {
  readonly seek: (timeMs: number) => void;
  readonly pause: () => void;
  readonly currentTimeMs: () => number;
  readonly mediaElement: () => HTMLVideoElement | null;
}

interface Flash {
  readonly ask: MediaKeyAct;
  readonly run: number;
  readonly press: number;
}

export interface VideoSize {
  readonly width: number;
  readonly height: number;
}

interface Playback {
  readonly playing: boolean;
  readonly at: number;
  readonly duration: number;
  readonly speed: number;
}

let soundOff = false;

export function dataUrlMediaType(dataUrl: string): string {
  return dataUrl.slice(dataUrl.indexOf(":") + 1, dataUrl.indexOf(";"));
}

export function dataUrlBytes(dataUrl: string): Uint8Array<ArrayBuffer> {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);

  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);

  return bytes;
}

interface HeldBlob {
  readonly url: string;
  holders: number;
}

const heldBlobs = new Map<string, HeldBlob>();

function holdBlob(dataUrl: string): string {
  const held = heldBlobs.get(dataUrl);

  if (held !== undefined) {
    held.holders += 1;

    return held.url;
  }

  const url = URL.createObjectURL(
    new Blob([dataUrlBytes(dataUrl)], { type: dataUrlMediaType(dataUrl) }),
  );

  heldBlobs.set(dataUrl, { url, holders: 1 });

  return url;
}

function letGoBlob(dataUrl: string): void {
  const held = heldBlobs.get(dataUrl);

  if (held === undefined) return;
  held.holders -= 1;

  queueMicrotask(() => {
    if (held.holders > 0 || heldBlobs.get(dataUrl) !== held) return;
    heldBlobs.delete(dataUrl);
    URL.revokeObjectURL(held.url);
  });
}

export function useBlobUrl(dataUrl: string): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    setUrl(holdBlob(dataUrl));

    return () => letGoBlob(dataUrl);
  }, [dataUrl]);

  return url;
}

function idAt(head: string, at: number, id: readonly number[]): boolean {
  return id.every((byte, offset) => head.charCodeAt(at + offset) === byte);
}

function frameSecondsOf(dataUrl: string): number {
  const start = dataUrl.indexOf(",") + 1;
  const head = atob(dataUrl.slice(start, start + HEADER_BASE64_CHARS));

  for (let at = 0; at < head.length && !idAt(head, at, WEBM_ID.CLUSTER); at += 1) {
    if (!idAt(head, at, WEBM_ID.DEFAULT_DURATION)) continue;
    const marker = head.charCodeAt(at + WEBM_ID.DEFAULT_DURATION.length);
    const size = marker & 0x7f;
    const from = at + WEBM_ID.DEFAULT_DURATION.length + 1;

    if ((marker & 0x80) === 0 || size === 0 || size > 8 || from + size > head.length) continue;
    let ns = 0;

    for (let byte = 0; byte < size; byte += 1) ns = ns * 256 + head.charCodeAt(from + byte);
    const seconds = ns / NS_PER_SECOND;

    if (seconds >= FRAME_S_BOUNDS.MIN && seconds <= FRAME_S_BOUNDS.MAX) return seconds;
  }

  return FALLBACK_FRAME_S;
}

function soundOf(dataUrl: string, hasSound: (head: Uint8Array) => boolean): boolean {
  const start = dataUrl.indexOf(",") + 1;
  const head = atob(dataUrl.slice(start, start + SOUND_HEAD_BASE64_CHARS));
  const bytes = new Uint8Array(head.length);

  for (let at = 0; at < head.length; at += 1) bytes[at] = head.charCodeAt(at);

  return hasSound(bytes);
}

type WebKitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

function useFullScreen(
  frame: RefObject<HTMLElement | null>,
  video: RefObject<WebKitVideo | null>,
): [boolean, () => void] {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const follow = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", follow);

    return () => document.removeEventListener("fullscreenchange", follow);
  }, [frame]);

  const toggle = () => {
    if (document.fullscreenElement === frame.current) {
      document.exitFullscreen().catch(() => undefined);

      return;
    }

    if (!document.fullscreenEnabled) {
      video.current?.webkitEnterFullscreen?.();

      return;
    }

    frame.current?.requestFullscreen().catch(() => undefined);
  };

  return [full, toggle];
}

function probeLength(video: HTMLVideoElement): void {
  if (!Number.isFinite(video.duration)) video.currentTime = Number.MAX_SAFE_INTEGER;
}

function stepFrame(video: HTMLVideoElement, frame: number, by: number): void {
  video.pause();
  const end = endOf(video);
  const last = Math.max(0, Math.ceil(end / frame) - 1);
  const shown = Math.min(last, Math.floor(video.currentTime / frame));
  const next = Math.min(last, Math.max(0, shown + by));
  video.currentTime = Math.min(end, (next + 0.5) * frame);
}

function playerKey(
  event: React.KeyboardEvent<HTMLElement>,
  video: HTMLVideoElement | null,
  frame: number,
  onFlash: (act: MediaKeyAct) => void,
): void {
  if (keyElsewhere(event)) return;
  const step = FRAME_KEYS.get(event.key);

  if (video === null || step === undefined || modifiedKey(event)) {
    mediaKey(event, video, onFlash);

    return;
  }

  stepFrame(video, frame, step);
  claimKey(event);
}

function BarButton({
  label,
  icon,
  keys,
  onPress,
}: {
  label: string;
  icon: React.ReactNode;
  keys?: ShortcutKeys | undefined;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Tooltip label={label} keys={keys} fixedCopy>
      <IconButton icon={icon} label={label} variant={BUTTON_VARIANT.MEDIA} onClick={onPress} />
    </Tooltip>
  );
}

function flashOn(was: Flash | undefined, ask: MediaKeyAct): Flash {
  const press = (was?.press ?? 0) + 1;

  if (was === undefined || was.ask.kind !== ask.kind)
    return { ask, run: (was?.run ?? 0) + 1, press };

  if (ask.kind === MEDIA_KEY_ACT.SPEED) return { ask, run: was.run, press };

  if (
    was.ask.kind === MEDIA_KEY_ACT.JUMP &&
    Math.sign(was.ask.seconds) === Math.sign(ask.seconds)
  ) {
    return {
      ask: { kind: MEDIA_KEY_ACT.JUMP, seconds: was.ask.seconds + ask.seconds },
      run: was.run,
      press,
    };
  }

  return { ask, run: was.run + 1, press };
}

function KeyFlash({ flash, onGone }: { flash: Flash; onGone: () => void }): React.JSX.Element {
  const { ask } = flash;
  const back = ask.kind === MEDIA_KEY_ACT.JUMP && ask.seconds < 0;

  const side =
    ask.kind === MEDIA_KEY_ACT.SPEED ? "justify-center" : back ? "justify-start" : "justify-end";

  return (
    <span
      className={`ui-video-player-flashes pointer-events-none absolute inset-0 flex items-center px-ui-24 ${side}`}
      aria-hidden="true"
    >
      <span key={flash.run} className="flex animate-tooltip-in">
        <span
          key={flash.press}
          className={`ui-video-player-flash ${MEDIA_PILL}`}
          onAnimationEnd={(event) => {
            if (event.animationName === FLASH_OUT) onGone();
          }}
        >
          {ask.kind === MEDIA_KEY_ACT.SPEED ? (
            speedText(ask.speed)
          ) : (
            <>
              {back ? <RewindIcon /> : null}
              {`${String(Math.abs(ask.seconds))} seconds`}
              {back ? null : <FastForwardIcon />}
            </>
          )}
        </span>
      </span>
    </span>
  );
}

const BAR =
  "ui-video-player-bar @container/video-bar absolute right-0 bottom-0 left-0 flex items-center gap-ui-4 bg-[linear-gradient(transparent,var(--color-veil))] px-ui-6 pt-ui-24 pb-ui-4 text-on-veil transition-opacity duration-(--ui-duration-fast) ease-motion-exit " +
  "group-data-[playing=true]/video-frame:[@media(hover:hover)]:opacity-0 group-data-[playing=true]/video-frame:group-hover/video-frame:opacity-100 group-data-[playing=true]/video-frame:[@media(hover:hover)]:group-focus-within/video-frame:opacity-100 group-data-[playing=true]/video-frame:[@media(hover:hover)]:data-[menu=true]:opacity-100 " +
  "[&_.ui-slider]:mx-ui-4 [&_.ui-slider]:h-ui-16 [&_.ui-slider>*]:h-full [&_.ui-slider]:accent-on-veil";

const BAR_EXTRA = "contents @max-[480px]/video-bar:hidden";

const BAR_TIME =
  "ui-video-player-time flex-none text-caption tabular-nums @max-[360px]/video-bar:hidden";

const FRAME =
  "ui-video-player-frame group/video-frame relative block max-h-[inherit] bg-veil focus:outline-none [&:fullscreen]:h-screen [&:fullscreen]:w-stage";

const VIDEO =
  "ui-video-player-video block h-auto w-auto max-w-full cursor-press group-[:fullscreen]/video-frame:size-full group-[:fullscreen]/video-frame:max-h-none group-[:fullscreen]/video-frame:max-w-none group-[:fullscreen]/video-frame:object-contain";

const LOADING =
  "ui-video-player-loading pointer-events-none absolute inset-0 flex items-center justify-center";

const PLAYER = "ui-video-player relative block w-fit max-w-full";

function VideoBar({
  playback,
  frame,
  full,
  viewer,
  muted,
  segments,
  onToggle,
  onMute,
  onStep,
  onSeek,
  onSpeed,
  onExpand,
  onFullScreen,
}: {
  playback: Playback;
  frame: number;
  full: boolean;
  viewer: boolean;
  muted: boolean | undefined;
  segments: readonly SliderSegment[];
  onToggle: () => void;
  onMute: () => void;
  onStep: (by: number) => void;
  onSeek: (at: number) => void;
  onSpeed: (speed: number) => void;
  onExpand: (() => void) | undefined;
  onFullScreen: () => void;
}): React.JSX.Element {
  const time = `${playheadText(playback.at * MS_PER_SECOND)} / ${playheadText(playback.duration * MS_PER_SECOND)}`;
  const segmented = segments.length > 0;
  const speedMenu = useMenu(true);

  return (
    <span className={BAR} data-menu={speedMenu.open !== undefined}>
      <BarButton
        label={playback.playing ? VIDEO_LABEL.PAUSE : VIDEO_LABEL.PLAY}
        icon={playback.playing ? <PauseIcon /> : <PlayIcon />}
        onPress={onToggle}
      />
      {muted === undefined ? null : (
        <BarButton
          label={muted ? VIDEO_LABEL.UNMUTE : VIDEO_LABEL.MUTE}
          icon={muted ? <SpeakerOffIcon /> : <SpeakerIcon />}
          onPress={onMute}
        />
      )}
      <span className={BAR_EXTRA}>
        <BarButton
          label={VIDEO_LABEL.PREVIOUS_FRAME}
          icon={<PreviousFrameIcon />}
          keys={FRAME_SHORTCUT.PREVIOUS}
          onPress={() => onStep(-1)}
        />
        <BarButton
          label={VIDEO_LABEL.NEXT_FRAME}
          icon={<NextFrameIcon />}
          keys={FRAME_SHORTCUT.NEXT}
          onPress={() => onStep(1)}
        />
      </span>
      <span className={BAR_TIME}>{time}</span>
      <Slider
        label={VIDEO_LABEL.SEEK}
        value={playback.at}
        max={playback.duration}
        step={frame}
        length={SLIDER_LENGTH.FILL}
        look={segmented ? SLIDER_LOOK.SEGMENTED : SLIDER_LOOK.TRACK}
        segments={segmented ? segments : undefined}
        valueText={time}
        onChange={onSeek}
      />
      <span className={viewer ? "contents" : BAR_EXTRA}>
        <SpeedMenu
          menu={speedMenu}
          speed={playback.speed}
          variant={BUTTON_VARIANT.MEDIA}
          onChoose={onSpeed}
        />
      </span>
      {onExpand === undefined || full ? null : (
        <BarButton label={VIDEO_LABEL.EXPAND} icon={<ExpandIcon />} onPress={onExpand} />
      )}
      <BarButton
        label={full ? VIDEO_LABEL.EXIT_FULL_SCREEN : VIDEO_LABEL.FULL_SCREEN}
        icon={full ? <ExitFullScreenIcon /> : <FullScreenIcon />}
        onPress={onFullScreen}
      />
    </span>
  );
}

export function VideoPlayer({
  dataUrl,
  label,
  hasSound,
  size,
  place = VIDEO_PLAYER_PLACE.INLINE,
  chapters,
  commentTimesMs,
  scrubber,
  onTimeChange,
  onExpand,
  overlay,
  ref,
}: {
  dataUrl: string;
  label: string;
  hasSound: (head: Uint8Array) => boolean;
  size?: VideoSize | undefined;
  place?: VideoPlayerPlace | undefined;
  chapters?: readonly RecordingChapterMark[] | undefined;
  commentTimesMs?: readonly number[] | undefined;
  scrubber?: VideoPlayerScrubber | undefined;
  onTimeChange?: ((timeMs: number) => void) | undefined;
  onExpand?: (() => void) | undefined;
  overlay?: ((video: HTMLVideoElement | null) => React.ReactNode) | undefined;
  ref?: Ref<VideoPlayerHandle> | undefined;
}): React.JSX.Element {
  const url = useBlobUrl(dataUrl);
  const video = useRef<HTMLVideoElement>(null);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const frame = useRef<HTMLSpanElement>(null);
  const [full, toggleFullScreen] = useFullScreen(frame, video);

  const [playback, setPlayback] = useState<Playback>({
    playing: false,
    at: 0,
    duration: 0,
    speed: NORMAL_SPEED,
  });

  const frameSeconds = useMemo(() => frameSecondsOf(dataUrl), [dataUrl]);
  const sound = useMemo(() => soundOf(dataUrl, hasSound), [dataUrl, hasSound]);
  const [muted, setMuted] = useState(soundOff);
  const [flash, setFlash] = useState<Flash>();
  const [natural, setNatural] = useState<VideoSize>();
  const [readUrl, setReadUrl] = useState<string>();
  const loaded = url !== undefined && readUrl === url;
  const viewer = place === VIDEO_PLAYER_PLACE.VIEWER;

  const waiting =
    loaded || size !== undefined
      ? undefined
      : {
          width: viewer ? undefined : LOADING_SIZE.width,
          aspectRatio: `${String(LOADING_SIZE.width)} / ${String(LOADING_SIZE.height)}`,
        };

  const kept = useMediaPlace(dataUrl);
  const [starts] = useState(() => viewer && !motionHeld());
  const onTimeChangeRef = useRef(onTimeChange);
  onTimeChangeRef.current = onTimeChange;
  const pendingSeek = useRef<{ dataUrl: string; at: number } | undefined>(undefined);

  const read = (shown: HTMLVideoElement, moved = true) => {
    const duration = Number.isFinite(shown.duration) ? shown.duration : 0;
    const at = Math.min(shown.currentTime, duration);
    setPlayback({
      playing: !shown.paused,
      at,
      duration,
      speed: shown.playbackRate,
    });
    onTimeChangeRef.current?.(at * MS_PER_SECOND);

    if (moved) kept.keep(shown);
    else kept.keepSpeed(shown);
  };

  usePlayingFrames(playback.playing, () => {
    if (video.current !== null) read(video.current);
  });

  const expand =
    onExpand === undefined
      ? undefined
      : () => {
          const shown = video.current;

          if (shown !== null) {
            shown.pause();
            notePictureOrigin(shown);
          }

          onExpand();
        };

  const applyPendingSeek = (shown: HTMLVideoElement) => {
    const queued = pendingSeek.current;

    if (queued === undefined || queued.dataUrl !== dataUrl || !Number.isFinite(shown.duration)) {
      return;
    }

    pendingSeek.current = undefined;
    shown.currentTime = Math.min(queued.at, shown.duration);
  };

  const seek = (at: number) => {
    const shown = video.current;

    if (shown !== null && Number.isFinite(shown.duration)) {
      pendingSeek.current = undefined;
      shown.currentTime = at;
    } else {
      pendingSeek.current = { dataUrl, at };

      if (shown !== null) shown.currentTime = at;
    }

    onTimeChangeRef.current?.(at * MS_PER_SECOND);
  };

  useImperativeHandle(ref, () => ({
    seek: (timeMs: number) => seek(timeMs / MS_PER_SECOND),
    pause: () => {
      video.current?.pause();
    },
    currentTimeMs: () => Math.round((video.current?.currentTime ?? 0) * MS_PER_SECOND),
    mediaElement: () => video.current,
  }));

  const segments = useMemo(
    () =>
      scrubber === VIDEO_PLAYER_SCRUBBER.TRACK || chapters === undefined
        ? []
        : chapterSegments(chapters, playback.duration * MS_PER_SECOND, commentTimesMs),
    [chapters, commentTimesMs, playback.duration, scrubber],
  );

  const player = (
    // biome-ignore lint/a11y/useSemanticElements: a player holds a video and its bar, not a form's controls, so it is no `<fieldset>`.
    <span
      ref={frame}
      className={FRAME}
      data-playing={playback.playing}
      data-full={full}
      tabIndex={-1}
      role="group"
      aria-label={VIDEO_LABEL.PLAYER}
      onKeyDownCapture={(event) =>
        playerKey(event, video.current, frameSeconds, (ask) => setFlash((was) => flashOn(was, ask)))
      }
    >
      <video
        ref={(node) => {
          video.current = node;
          setVideoEl((was) => (was === node ? was : node));
        }}
        className={`${VIDEO} ${viewer ? "w-full" : "max-h-video-player"}`}
        src={url}
        width={size?.width}
        height={size?.height}
        style={waiting}
        aria-label={label === "" ? VIDEO_LABEL.VIDEO : `${VIDEO_LABEL.VIDEO}: ${label}`}
        autoPlay={starts}
        muted={!sound || muted}
        playsInline
        preload={viewer ? "auto" : "metadata"}
        onClick={() => {
          frame.current?.focus({ preventScroll: true });
          toggleOf(video.current);
        }}
        onLoadedMetadata={(event) => {
          const shown = event.currentTarget;

          if (viewer) setNatural({ width: shown.videoWidth, height: shown.videoHeight });
          setReadUrl(url);
          kept.forget();
          probeLength(shown);
          kept.resume(shown);
          applyPendingSeek(shown);
          read(shown);
        }}
        onDurationChange={(event) => {
          kept.resume(event.currentTarget);
          applyPendingSeek(event.currentTarget);
          read(event.currentTarget);
        }}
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
      {flash === undefined ? null : <KeyFlash flash={flash} onGone={() => setFlash(undefined)} />}
      {overlay?.(videoEl)}
      {loaded ? (
        <VideoBar
          playback={playback}
          frame={frameSeconds}
          full={full}
          viewer={viewer}
          muted={sound ? muted : undefined}
          segments={segments}
          onToggle={() => toggleOf(video.current)}
          onMute={() => {
            soundOff = !muted;
            setMuted(soundOff);
          }}
          onStep={(by) => {
            if (video.current !== null) stepFrame(video.current, frameSeconds, by);
          }}
          onSeek={seek}
          onSpeed={(speed) => setSpeed(video.current, speed)}
          onExpand={expand}
          onFullScreen={toggleFullScreen}
        />
      ) : (
        <span className={LOADING}>
          <Spinner
            label={VIDEO_LABEL.LOADING}
            size={SPINNER_SIZE.REGION}
            ink={SPINNER_INK.ON_VEIL}
            means={SPINNER_MEANS.PROGRESS}
          />
        </span>
      )}
    </span>
  );

  if (viewer) {
    return (
      <span
        className={`${PLAYER} max-h-full`}
        data-place={place}
        style={
          natural === undefined
            ? undefined
            : cssCustomProperties({
                "--ui-video-natural-width": natural.width,
                "--ui-video-natural-height": natural.height,
              })
        }
      >
        {player}
      </span>
    );
  }

  return (
    <Card
      as={CARD_ELEMENT.SPAN}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
      className={PLAYER}
      data-place={place}
    >
      <EdgeClip as={EDGE_CLIP_ELEMENT.SPAN} layout={EDGE_CLIP_LAYOUT.BLOCK}>
        {player}
      </EdgeClip>
    </Card>
  );
}
