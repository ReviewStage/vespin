import {
  PAIRED_STEP_CELL_KIND,
  type PairedRecordingStep,
  pairedStepCell,
  pairRecordingMarks,
  RECORDING_COMPARISON_LABEL,
  RECORDING_COMPARISON_SIDE,
  RECORDING_MARK_KIND,
  type RecordingComparisonSide,
  type RecordingMark as WireRecordingMark,
} from "@repo/features/recording-wire";
import { playheadText } from "@repo/features/time-format";
import { useMemo, useRef, useState } from "react";
import { ExpandIcon, PauseIcon, PlayIcon } from "../../icons/lucide-glyphs.js";
import { motionHeld } from "../../motion-timing.js";
import { usePlayingFrames } from "../../playing-frames.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { BUTTON_VARIANT, IconButton } from "../button/button.js";
import { CARD_CORNER, CARD_ELEMENT, CARD_PADDING, Card } from "../card/card.js";
import { EDGE_CLIP_ELEMENT, EDGE_CLIP_LAYOUT, EdgeClip } from "../edge-clip/edge-clip.js";
import {
  MEDIA_SPEEDS,
  NORMAL_SPEED,
  nextSpeed,
  SpeedButton,
  toggleOf,
} from "../media-controls/media-controls.js";
import { SCROLL_SIZE, ScrollArea } from "../scroll-area/scroll-area.js";
import { SLIDER_LENGTH, SLIDER_LOOK, Slider } from "../slider/slider.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";
import { chapterSegments, type RecordingChapterMark } from "./recording-marks.js";
import { useBlobUrl, VIDEO_PLAYER_PLACE, type VideoPlayerPlace } from "./video-player.js";

const MS_PER_SECOND = 1_000;
const SYNC_DRIFT_SECONDS = 0.12;

const BEFORE_AFTER_LABEL = {
  GROUP: "Before and after comparison player",
  BEFORE: "Before",
  AFTER: "After",
  PLAY: "Play",
  PAUSE: "Pause",
  SEEK: "Seek",
  EXPAND: "Expand",
  STEPS: "Before and after steps",
  COL_TIME: "Time",
  COL_STEP: "Step",
} as const;

const EMPTY_MARKS: readonly WireRecordingMark[] = [];

function finiteDuration(video: HTMLVideoElement | null): number {
  if (video === null || !Number.isFinite(video.duration) || video.duration < 0) return 0;

  return video.duration;
}

function activePairedStepIndex(
  steps: readonly PairedRecordingStep[],
  currentTimeMs: number,
): number {
  let active = -1;

  for (const step of steps) {
    if (step.timeMs <= currentTimeMs) active = step.index;
  }

  return active;
}

function sideHeading(prefix: string, detail: string): string {
  return detail.toLowerCase() === prefix.toLowerCase() ? prefix : `${prefix} · ${detail}`;
}

function startVideo(video: HTMLVideoElement | null, speed: number): void {
  if (video === null) return;
  video.playbackRate = speed;

  if (video.paused) toggleOf(video);
}

function setVideoTime(video: HTMLVideoElement | null, seconds: number): void {
  if (video === null) return;
  const duration = finiteDuration(video);
  video.currentTime = duration > 0 ? Math.min(seconds, duration) : Math.max(0, seconds);
}

function PairedStepNote({
  step,
  side,
}: {
  readonly step: PairedRecordingStep;
  readonly side: RecordingComparisonSide;
}): React.JSX.Element {
  const cell = pairedStepCell(step, side);

  return (
    <span
      className={`min-w-0 text-caption text-muted-foreground ${
        cell.kind === PAIRED_STEP_CELL_KIND.ABSENT ? "italic" : ""
      }`}
    >
      {cell.text}
    </span>
  );
}

export interface BeforeAfterPlayerProps {
  readonly beforeDataUrl: string;
  readonly afterDataUrl: string;
  readonly label: string;
  readonly beforeLabel?: string | undefined;
  readonly afterLabel?: string | undefined;
  readonly beforeMarks?: readonly WireRecordingMark[] | undefined;
  readonly afterMarks?: readonly WireRecordingMark[] | undefined;
  readonly place?: VideoPlayerPlace | undefined;
  readonly onExpand?: (() => void) | undefined;
}

export function BeforeAfterPlayer({
  beforeDataUrl,
  afterDataUrl,
  label,
  beforeLabel = RECORDING_COMPARISON_LABEL.BEFORE,
  afterLabel = RECORDING_COMPARISON_LABEL.AFTER,
  beforeMarks = EMPTY_MARKS,
  afterMarks = EMPTY_MARKS,
  place = VIDEO_PLAYER_PLACE.INLINE,
  onExpand,
}: BeforeAfterPlayerProps): React.JSX.Element {
  const beforeUrl = useBlobUrl(beforeDataUrl);
  const afterUrl = useBlobUrl(afterDataUrl);
  const beforeRef = useRef<HTMLVideoElement>(null);
  const afterRef = useRef<HTMLVideoElement>(null);
  const stepOffsetRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeedState] = useState<number>(NORMAL_SPEED);

  const viewer = place === VIDEO_PLAYER_PLACE.VIEWER;
  const [starts] = useState(() => viewer && !motionHeld());

  const paired = useMemo(
    () => pairRecordingMarks(beforeMarks, afterMarks),
    [beforeMarks, afterMarks],
  );

  const uiChapters = useMemo(
    (): readonly RecordingChapterMark[] =>
      paired.chapters.map((chapter) => ({
        kind: RECORDING_MARK_KIND.CHAPTER,
        title: chapter.text,
        timeMs: chapter.timeMs,
      })),
    [paired.chapters],
  );

  const segments = useMemo(
    () =>
      uiChapters.length > 0 && duration > 0
        ? chapterSegments(uiChapters, duration * MS_PER_SECOND)
        : [],
    [uiChapters, duration],
  );

  const currentTimeMs = at * MS_PER_SECOND;
  const activeStep = activePairedStepIndex(paired.steps, currentTimeMs);

  const syncDuration = () => {
    const next = Math.max(finiteDuration(beforeRef.current), finiteDuration(afterRef.current));

    if (next > 0) setDuration(next);
  };

  const readPlayhead = () => {
    const beforeVideo = beforeRef.current;
    const afterVideo = afterRef.current;
    const beforeDur = finiteDuration(beforeVideo);
    const afterDur = finiteDuration(afterVideo);
    const maxDur = Math.max(beforeDur, afterDur);
    const beforeActive = beforeVideo !== null && !beforeVideo.paused && !beforeVideo.ended;
    const afterActive = afterVideo !== null && !afterVideo.paused && !afterVideo.ended;

    const afterLeads =
      afterActive && !beforeActive
        ? true
        : beforeActive && !afterActive
          ? false
          : afterDur >= beforeDur;

    const lead = afterLeads ? afterVideo : beforeVideo;
    const follow = afterLeads ? beforeVideo : afterVideo;
    const followDur = afterLeads ? beforeDur : afterDur;

    if (maxDur > 0) setDuration(maxDur);

    if (lead === null) return;
    const leadAt = Math.min(lead.currentTime, maxDur > 0 ? maxDur : lead.currentTime);
    setAt(leadAt);

    const expectedFollowAt = afterLeads
      ? leadAt + stepOffsetRef.current
      : leadAt - stepOffsetRef.current;

    if (
      follow !== null &&
      !lead.paused &&
      !follow.ended &&
      followDur > 0 &&
      expectedFollowAt >= 0 &&
      expectedFollowAt < followDur &&
      Math.abs(follow.currentTime - expectedFollowAt) > SYNC_DRIFT_SECONDS
    ) {
      follow.currentTime = expectedFollowAt;
    }

    const bothEnded =
      (beforeVideo === null || beforeVideo.ended || beforeVideo.paused) &&
      (afterVideo === null || afterVideo.ended || afterVideo.paused);

    if (bothEnded && playing) setPlaying(false);
  };

  usePlayingFrames(playing, readPlayhead);

  const pauseBoth = () => {
    beforeRef.current?.pause();
    afterRef.current?.pause();
    setPlaying(false);
  };

  const playBoth = () => {
    const beforeVideo = beforeRef.current;
    const afterVideo = afterRef.current;
    const beforeDur = finiteDuration(beforeVideo);
    const afterDur = finiteDuration(afterVideo);
    const maxDur = Math.max(beforeDur, afterDur);

    if (maxDur > 0 && at >= maxDur - 0.05) {
      stepOffsetRef.current = 0;
      setVideoTime(beforeVideo, 0);
      setVideoTime(afterVideo, 0);
      setAt(0);
    }

    const canPlayBefore =
      beforeVideo !== null && (beforeDur === 0 || beforeVideo.currentTime < beforeDur - 0.05);

    const canPlayAfter =
      afterVideo !== null && (afterDur === 0 || afterVideo.currentTime < afterDur - 0.05);

    if (canPlayBefore) startVideo(beforeVideo, speed);

    if (canPlayAfter) startVideo(afterVideo, speed);

    setPlaying(canPlayBefore || canPlayAfter);
  };

  const togglePlay = () => {
    if (playing) pauseBoth();
    else playBoth();
  };

  const seekBoth = (seconds: number) => {
    stepOffsetRef.current = 0;
    const clamped = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);
    setVideoTime(beforeRef.current, clamped);
    setVideoTime(afterRef.current, clamped);
    setAt(clamped);
  };

  const seekStep = (step: PairedRecordingStep) => {
    const beforeTarget = (step.beforeTimeMs ?? step.timeMs) / MS_PER_SECOND;
    const afterTarget = (step.afterTimeMs ?? step.timeMs) / MS_PER_SECOND;
    stepOffsetRef.current = beforeTarget - afterTarget;
    setVideoTime(beforeRef.current, beforeTarget);
    setVideoTime(afterRef.current, afterTarget);
    setAt(step.timeMs / MS_PER_SECOND);
  };

  const cycleSpeed = () => {
    const next = nextSpeed(MEDIA_SPEEDS.VIDEO, speed);
    setSpeedState(next);

    if (beforeRef.current !== null) beforeRef.current.playbackRate = next;

    if (afterRef.current !== null) afterRef.current.playbackRate = next;
  };

  const expand =
    onExpand === undefined
      ? undefined
      : () => {
          pauseBoth();
          onExpand();
        };

  const beforeHeading = sideHeading(BEFORE_AFTER_LABEL.BEFORE, beforeLabel);
  const afterHeading = sideHeading(BEFORE_AFTER_LABEL.AFTER, afterLabel);

  const inner = (
    // biome-ignore lint/a11y/useSemanticElements: a comparison player holds two synced videos, a scrubber, and a step table, not a form fieldset.
    <div
      className={`ui-before-after flex min-h-0 min-w-0 flex-col bg-surface ${viewer ? "size-full" : "w-full"}`}
      role="group"
      aria-label={`${BEFORE_AFTER_LABEL.GROUP}: ${label}`}
    >
      <ReplayPrivate>
        <div className="grid flex-none grid-cols-2 divide-x divide-border border-b border-border bg-surface">
          <div className="flex min-w-0 items-center px-list-inset py-ui-6">
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.GROUP}>
              {beforeHeading}
            </Text>
          </div>
          <div className="flex min-w-0 items-center px-list-inset py-ui-6">
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.GROUP}>
              {afterHeading}
            </Text>
          </div>
        </div>
      </ReplayPrivate>

      <div className="grid min-h-0 flex-auto grid-cols-2 divide-x divide-border bg-surface">
        <div className="grid grid-cols-1 place-items-center overflow-hidden bg-surface">
          <video
            ref={beforeRef}
            className={`block h-auto w-full cursor-press object-contain ${viewer ? "max-h-full" : "max-h-video-player"}`}
            src={beforeUrl}
            aria-label={`${beforeHeading}: ${label}`}
            autoPlay={starts}
            muted
            playsInline
            preload={viewer ? "auto" : "metadata"}
            onClick={togglePlay}
            onPlay={() => setPlaying(true)}
            onLoadedMetadata={syncDuration}
            onDurationChange={syncDuration}
            onTimeUpdate={readPlayhead}
            onEnded={readPlayhead}
          />
        </div>
        <div className="grid grid-cols-1 place-items-center overflow-hidden bg-surface">
          <video
            ref={afterRef}
            className={`block h-auto w-full cursor-press object-contain ${viewer ? "max-h-full" : "max-h-video-player"}`}
            src={afterUrl}
            aria-label={`${afterHeading}: ${label}`}
            autoPlay={starts}
            muted
            playsInline
            preload={viewer ? "auto" : "metadata"}
            onClick={togglePlay}
            onPlay={() => setPlaying(true)}
            onLoadedMetadata={syncDuration}
            onDurationChange={syncDuration}
            onTimeUpdate={readPlayhead}
            onEnded={readPlayhead}
          />
        </div>
      </div>

      <div className="ui-before-after-bar flex flex-none items-center gap-tight-gap border-t border-border bg-surface px-row-inset py-ui-6">
        <Tooltip label={playing ? BEFORE_AFTER_LABEL.PAUSE : BEFORE_AFTER_LABEL.PLAY} fixedCopy>
          <IconButton
            variant={BUTTON_VARIANT.QUIET}
            label={playing ? BEFORE_AFTER_LABEL.PAUSE : BEFORE_AFTER_LABEL.PLAY}
            icon={playing ? <PauseIcon /> : <PlayIcon />}
            onClick={togglePlay}
          />
        </Tooltip>
        <span className="flex-none text-caption tabular-nums text-muted-foreground">
          {playheadText(currentTimeMs)} / {playheadText(duration * MS_PER_SECOND)}
        </span>
        <Slider
          label={BEFORE_AFTER_LABEL.SEEK}
          value={at}
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.05}
          length={SLIDER_LENGTH.FILL}
          look={segments.length > 0 ? SLIDER_LOOK.SEGMENTED : SLIDER_LOOK.TRACK}
          segments={segments.length > 0 ? segments : undefined}
          onChange={seekBoth}
        />
        <SpeedButton speed={speed} variant={BUTTON_VARIANT.QUIET} onPress={cycleSpeed} />
        {expand === undefined ? null : (
          <Tooltip label={BEFORE_AFTER_LABEL.EXPAND} fixedCopy>
            <IconButton
              variant={BUTTON_VARIANT.QUIET}
              label={BEFORE_AFTER_LABEL.EXPAND}
              icon={<ExpandIcon />}
              onClick={expand}
            />
          </Tooltip>
        )}
      </div>

      {viewer && paired.steps.length > 0 ? (
        <ReplayPrivate>
          <section
            className="ui-before-after-table flex min-h-0 flex-none flex-col border-t border-border bg-surface"
            aria-label={BEFORE_AFTER_LABEL.STEPS}
          >
            <div className="ui-before-after-row grid flex-none items-center gap-item-gap border-b border-border bg-well px-list-inset py-ui-6">
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION}>
                {BEFORE_AFTER_LABEL.COL_TIME}
              </Text>
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION}>
                {BEFORE_AFTER_LABEL.COL_STEP}
              </Text>
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION}>
                {beforeHeading}
              </Text>
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION}>
                {afterHeading}
              </Text>
            </div>
            <ScrollArea size={SCROLL_SIZE.CONTENT}>
              <div className="flex flex-col">
                {paired.groups.map((group) => (
                  <div key={group.key} className="flex flex-col">
                    {group.chapter === undefined ? null : (
                      <div className="border-b border-border bg-surface px-list-inset py-ui-6">
                        <Text as={TEXT_ELEMENT.H3} variant={TEXT_VARIANT.GROUP}>
                          {group.chapter.text}
                        </Text>
                      </div>
                    )}
                    {group.steps.map((step) => {
                      const isActive = step.index === activeStep;

                      return (
                        <button
                          key={`${String(step.index)}-${String(step.timeMs)}-${step.text}`}
                          type="button"
                          aria-current={isActive ? "step" : undefined}
                          className={`ui-before-after-row grid w-full cursor-press items-baseline gap-item-gap border-0 border-b border-border px-list-inset py-ui-6 text-left ${
                            isActive
                              ? "bg-fill-subtle text-foreground"
                              : "bg-surface text-foreground hover:bg-fill-subtle"
                          }`}
                          onClick={() => seekStep(step)}
                        >
                          <span className="text-caption tabular-nums text-muted-foreground">
                            {playheadText(step.timeMs)}
                          </span>
                          <span className="min-w-0 text-label text-foreground">{step.text}</span>
                          <PairedStepNote step={step} side={RECORDING_COMPARISON_SIDE.BEFORE} />
                          <PairedStepNote step={step} side={RECORDING_COMPARISON_SIDE.AFTER} />
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </ScrollArea>
          </section>
        </ReplayPrivate>
      ) : null}
    </div>
  );

  if (viewer) return inner;

  return (
    <Card
      as={CARD_ELEMENT.DIV}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
      className="ui-before-after-card w-full max-w-full"
    >
      <EdgeClip as={EDGE_CLIP_ELEMENT.DIV} layout={EDGE_CLIP_LAYOUT.BLOCK}>
        {inner}
      </EdgeClip>
    </Card>
  );
}
