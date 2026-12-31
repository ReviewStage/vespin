import { useMemo, useRef, useState } from "react";
import { ExpandIcon, PauseIcon, PlayIcon } from "../../icons/lucide-glyphs.js";
import { motionHeld } from "../../motion-timing.js";
import { usePlayingFrames } from "../../playing-frames.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { BUTTON_VARIANT, IconButton } from "../button/button.js";
import { CARD_CORNER, CARD_ELEMENT, CARD_PADDING, Card } from "../card/card.js";
import { EDGE_CLIP_ELEMENT, EDGE_CLIP_LAYOUT, EdgeClip } from "../edge-clip/edge-clip.js";
import { NORMAL_SPEED, SpeedMenu, toggleOf } from "../media-controls/media-controls.js";
import { playheadText } from "../media-controls/playhead-text.js";
import { useMenu } from "../menu/menu.js";
import { SCROLL_SIZE, ScrollArea } from "../scroll-area/scroll-area.js";
import { SLIDER_LENGTH, SLIDER_LOOK, Slider } from "../slider/slider.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";
import { chapterSegments, RECORDING_MARK_KIND } from "./recording-marks.js";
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

const ABSENT = "absent";

interface ComparedCell {
  readonly kind: string;
  readonly text: string;
}

export interface ComparedStep {
  readonly index: number;
  readonly text: string;
  readonly timeMs: number;
  readonly beforeTimeMs: number | undefined;
  readonly afterTimeMs: number | undefined;
  readonly before: ComparedCell;
  readonly after: ComparedCell;
}

interface ComparedChapter {
  readonly text: string;
  readonly timeMs: number;
}

export interface ComparedMarks {
  readonly chapters: readonly ComparedChapter[];
  readonly groups: readonly {
    readonly key: string;
    readonly chapter: ComparedChapter | undefined;
    readonly steps: readonly ComparedStep[];
  }[];
}

function finiteDuration(video: HTMLVideoElement | null): number {
  if (video === null || !Number.isFinite(video.duration) || video.duration < 0) return 0;

  return video.duration;
}

function activePairedStepIndex(steps: readonly ComparedStep[], currentTimeMs: number): number {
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

function ComparedNote({ cell }: { readonly cell: ComparedCell }): React.JSX.Element {
  return (
    <span
      className={`min-w-0 text-caption text-muted-foreground ${
        cell.kind === ABSENT ? "italic" : ""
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
  readonly beforeLabel: string;
  readonly afterLabel: string;
  readonly marks: ComparedMarks;
  readonly place?: VideoPlayerPlace | undefined;
  readonly onExpand?: (() => void) | undefined;
}

export function BeforeAfterPlayer({
  beforeDataUrl,
  afterDataUrl,
  label,
  beforeLabel,
  afterLabel,
  marks,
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
  const speedMenu = useMenu(true);
  const [speed, setSpeedState] = useState<number>(NORMAL_SPEED);

  const viewer = place === VIDEO_PLAYER_PLACE.VIEWER;
  const [starts] = useState(() => viewer && !motionHeld());

  const steps = useMemo(() => marks.groups.flatMap((group) => group.steps), [marks]);

  const segments = useMemo(
    () =>
      chapterSegments(
        marks.chapters.map(({ text, timeMs }) => ({
          kind: RECORDING_MARK_KIND.CHAPTER,
          title: text,
          timeMs,
        })),
        duration * MS_PER_SECOND,
      ),
    [marks, duration],
  );

  const currentTimeMs = at * MS_PER_SECOND;
  const activeStep = activePairedStepIndex(steps, currentTimeMs);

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

  const seekStep = (step: ComparedStep) => {
    const beforeTarget = (step.beforeTimeMs ?? step.timeMs) / MS_PER_SECOND;
    const afterTarget = (step.afterTimeMs ?? step.timeMs) / MS_PER_SECOND;
    stepOffsetRef.current = beforeTarget - afterTarget;
    setVideoTime(beforeRef.current, beforeTarget);
    setVideoTime(afterRef.current, afterTarget);
    setAt(step.timeMs / MS_PER_SECOND);
  };

  const chooseSpeed = (next: number) => {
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

  const sides = [
    {
      side: BEFORE_AFTER_LABEL.BEFORE,
      ref: beforeRef,
      url: beforeUrl,
      heading: beforeHeading,
    },
    { side: BEFORE_AFTER_LABEL.AFTER, ref: afterRef, url: afterUrl, heading: afterHeading },
  ];

  const inner = (
    // biome-ignore lint/a11y/useSemanticElements: a comparison player holds two synced videos, a scrubber, and a step table, not a form fieldset.
    <div
      className={`ui-before-after flex min-h-0 min-w-0 flex-col bg-surface ${viewer ? "size-full" : "w-full"}`}
      role="group"
      aria-label={`${BEFORE_AFTER_LABEL.GROUP}: ${label}`}
    >
      <ReplayPrivate>
        <div className="grid flex-none grid-cols-2 divide-x divide-border border-b border-border bg-surface">
          {sides.map(({ side, heading }) => (
            <div key={side} className="flex min-w-0 items-center px-list-inset py-ui-6">
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.GROUP}>
                {heading}
              </Text>
            </div>
          ))}
        </div>
      </ReplayPrivate>

      <div className="grid min-h-0 flex-auto grid-cols-2 divide-x divide-border bg-surface">
        {sides.map(({ side, ref, url, heading }) => (
          <div
            key={side}
            className="grid grid-cols-1 place-items-center overflow-hidden bg-surface"
          >
            <video
              ref={ref}
              className={`block h-auto w-full cursor-press object-contain ${viewer ? "max-h-full" : "max-h-video-player"}`}
              src={url}
              aria-label={`${heading}: ${label}`}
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
        ))}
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
        <SpeedMenu
          menu={speedMenu}
          speed={speed}
          variant={BUTTON_VARIANT.QUIET}
          onChoose={chooseSpeed}
        />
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

      {viewer && steps.length > 0 ? (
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
                {marks.groups.map((group) => (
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
                          <ComparedNote cell={step.before} />
                          <ComparedNote cell={step.after} />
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
