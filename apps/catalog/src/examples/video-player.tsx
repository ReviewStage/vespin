import { groupRecordingMarks } from "@repo/features/recording-marks";
import type { RecordingMark as WireRecordingMark } from "@repo/features/recording-wire";
import { comparedRecordingMarks } from "@repo/features/recording-wire";
import { recordingHasSound } from "@repo/features/video-signature";
import {
  BeforeAfterPlayer,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  GAP,
  Inline,
  RECORDING_MARK_KIND,
  RECORDING_STEP_RAIL_VIEW,
  type RecordingMark,
  RecordingStepRail,
  recordingChapters,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  VIDEO_PLAYER_PLACE,
  VideoPlayer,
  type VideoPlayerHandle,
} from "@repo/ui";
import { Predicate } from "effect";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const RECORDING = { WIDTH: 640, HEIGHT: 400, FRAMES: 90 } as const;

const STAND_IN = { RECORDING: "recording", UNSUPPORTED: "unsupported" } as const;

type StandIn = (typeof STAND_IN)[keyof typeof STAND_IN] | { readonly url: string };

const STAND_IN_WORDS = {
  [STAND_IN.RECORDING]: "Recording a stand-in video…",
  [STAND_IN.UNSUPPORTED]:
    "This browser cannot record a WebM, so there is no stand-in video to play.",
} as const satisfies Record<(typeof STAND_IN)[keyof typeof STAND_IN], string>;

const UNREAD_URL = "data:video/webm;base64,GkXfow==";

const TONE_HZ = 440;

const INK = { PAGE: "#f5f5f7", ROW: "#e3e3e8", BUTTON: "#3d5ac8" } as const;

function drawFrame(pen: CanvasRenderingContext2D, at: number): void {
  pen.fillStyle = INK.PAGE;
  pen.fillRect(0, 0, RECORDING.WIDTH, RECORDING.HEIGHT);
  pen.fillStyle = INK.ROW;
  pen.fillRect(40, 60, 560, 36);
  pen.fillRect(40, 110, 560, 36);
  pen.fillStyle = INK.BUTTON;
  pen.fillRect(40 + at * 5, 220, 110, 34);
}

function recordStandIn(done: (url: string) => void, sound: boolean): () => void {
  const canvas = document.createElement("canvas");
  canvas.width = RECORDING.WIDTH;
  canvas.height = RECORDING.HEIGHT;
  const pen = canvas.getContext("2d");

  if (pen === null) return () => undefined;
  const stream = canvas.captureStream(30);
  const audio = sound ? new AudioContext() : undefined;

  if (audio !== undefined) {
    const tone = audio.createOscillator();
    const out = audio.createMediaStreamDestination();
    tone.frequency.value = TONE_HZ;
    tone.connect(out);
    tone.start();

    for (const track of out.stream.getAudioTracks()) stream.addTrack(track);
  }

  const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
  const parts: Blob[] = [];
  let gone = false;
  recorder.ondataavailable = (event) => parts.push(event.data);
  recorder.onstop = () => {
    audio?.close().catch(() => undefined);
    const reader = new FileReader();
    reader.onload = () => {
      if (!gone && Predicate.isString(reader.result)) done(reader.result);
    };

    reader.readAsDataURL(new Blob(parts, { type: "video/webm" }));
  };

  let at = 0;
  let frame = 0;

  const draw = () => {
    drawFrame(pen, at);
    at += 1;

    if (at < RECORDING.FRAMES) frame = requestAnimationFrame(draw);
    else recorder.stop();
  };

  recorder.start();
  frame = requestAnimationFrame(draw);

  return () => {
    gone = true;
    cancelAnimationFrame(frame);

    if (recorder.state !== "inactive") recorder.stop();
  };
}

function canRecord(): boolean {
  return typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("video/webm");
}

export function useStandIn(sound = false): StandIn {
  const [standIn, setStandIn] = useState<StandIn>(() =>
    canRecord() ? STAND_IN.RECORDING : STAND_IN.UNSUPPORTED,
  );

  useEffect(() => {
    if (!canRecord()) return undefined;

    return recordStandIn((url) => setStandIn({ url }), sound);
  }, [sound]);

  return standIn;
}

const FOUR_STEP_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.STEP, text: "Open billing settings", timeMs: 0 },
  {
    kind: RECORDING_MARK_KIND.STEP,
    text: "Switch to annual plan",
    timeMs: 6_000,
    note: "Shows 20% discount summary",
  },
  { kind: RECORDING_MARK_KIND.STEP, text: "Confirm payment method", timeMs: 14_000 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Verify updated invoice banner", timeMs: 22_000 },
];

const TWELVE_STEP_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, title: "Sign in & workspace", timeMs: 0 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Open sign-in page", timeMs: 0 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Enter staging credentials", timeMs: 4_000 },
  {
    kind: RECORDING_MARK_KIND.STEP,
    text: "Select Acme workspace",
    timeMs: 9_000,
    note: "Redirects to active tasks",
  },
  { kind: RECORDING_MARK_KIND.STEP, text: "Confirm sidebar counts load", timeMs: 14_000 },
  { kind: RECORDING_MARK_KIND.CHAPTER, title: "Create & assign task", timeMs: 18_000 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Open new task dialog", timeMs: 18_000 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Fill title and repository", timeMs: 23_000 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Attach design screenshot", timeMs: 29_000 },
  {
    kind: RECORDING_MARK_KIND.STEP,
    text: "Submit and open task view",
    timeMs: 35_000,
    note: "Agent starts automatically",
  },
  { kind: RECORDING_MARK_KIND.CHAPTER, title: "Review & merge", timeMs: 42_000 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Open pull request diff", timeMs: 42_000 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Leave inline review comment", timeMs: 48_000 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Check status checks green", timeMs: 53_000 },
  { kind: RECORDING_MARK_KIND.STEP, text: "Confirm merge banner appears", timeMs: 58_000 },
];

const TWELVE_STEP_COMMENT_TIMES_MS: readonly number[] = [4_000, 9_500, 31_000, 33_000, 36_000];

function ChapteredPreview({
  url,
  label,
  marks,
  initialTimeMs,
  commentTimesMs,
}: {
  url: string;
  label: string;
  marks: readonly RecordingMark[];
  initialTimeMs: number;
  commentTimesMs?: readonly number[] | undefined;
}): React.JSX.Element {
  const player = useRef<VideoPlayerHandle>(null);
  const [timeMs, setTimeMs] = useState(initialTimeMs);
  const [collapsed, setCollapsed] = useState(false);
  const chapters = useMemo(() => recordingChapters(marks), [marks]);
  const groups = useMemo(() => groupRecordingMarks(marks), [marks]);

  const seek = (nextMs: number) => {
    setTimeMs(nextMs);
    player.current?.seek(nextMs);
  };

  return (
    <Stack gap={GAP.ICON}>
      <Inline gap={GAP.ICON}>
        <Button
          variant={BUTTON_VARIANT.SUBTLE}
          size={BUTTON_SIZE.COMPACT}
          onClick={() => setCollapsed((was) => !was)}
        >
          {collapsed ? "Expand rail" : "Collapse rail"}
        </Button>
      </Inline>
      <div className="flex flex-wrap items-start gap-ui-16">
        <VideoPlayer
          hasSound={recordingHasSound}
          ref={player}
          dataUrl={url}
          label={label}
          chapters={chapters.length > 0 ? chapters : undefined}
          commentTimesMs={commentTimesMs}
          onTimeChange={(nextMs) => {
            if (nextMs > 0) setTimeMs(nextMs);
          }}
        />
        <div className={collapsed ? "w-ui-24 flex-none" : "w-[280px] flex-none"}>
          <RecordingStepRail
            groups={groups}
            currentTimeMs={timeMs}
            onSeek={seek}
            commentTimesMs={commentTimesMs}
            view={
              collapsed ? RECORDING_STEP_RAIL_VIEW.COLLAPSED : RECORDING_STEP_RAIL_VIEW.EXPANDED
            }
            onExpand={() => setCollapsed(false)}
          />
        </div>
      </div>
    </Stack>
  );
}

const BEFORE_AFTER_BEFORE_MARKS: readonly WireRecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open invite link from email" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 1_200,
    text: "Click Accept invite",
    note: "This invite has expired",
  },
];

const BEFORE_AFTER_AFTER_MARKS: readonly WireRecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open invite link from email" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 1_200,
    text: "Click Accept invite",
    note: "Hunter Park joined Acme",
  },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 2_400, text: "Land on the Inbox" },
];

const BEFORE_AFTER_MARKS = comparedRecordingMarks(
  BEFORE_AFTER_BEFORE_MARKS,
  BEFORE_AFTER_AFTER_MARKS,
);

function VideoPlayers(): React.JSX.Element {
  const standIn = useStandIn();
  const heard = useStandIn(true);
  const [expanded, setExpanded] = useState(0);

  if (Predicate.isString(standIn)) {
    return (
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {STAND_IN_WORDS[standIn]}
      </Text>
    );
  }

  const { url } = standIn;

  return (
    <>
      <CatalogSection id="video-player-inline" title="In place of a picture">
        <Stack gap={GAP.ICON}>
          <VideoPlayer
            hasSound={recordingHasSound}
            dataUrl={url}
            label="A button sliding across a page"
            onExpand={() => setExpanded((was) => was + 1)}
          />
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {`Expanded ${String(expanded)} ${expanded === 1 ? "time" : "times"}`}
          </Text>
        </Stack>
      </CatalogSection>
      <CatalogSection id="video-player-viewer" title="In the viewer">
        <VideoPlayer
          hasSound={recordingHasSound}
          dataUrl={url}
          label="A button sliding across a page"
          place={VIDEO_PLAYER_PLACE.VIEWER}
        />
      </CatalogSection>
      <CatalogSection id="video-player-sound" title="With sound">
        {Predicate.isString(heard) ? (
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {STAND_IN_WORDS[heard]}
          </Text>
        ) : (
          <VideoPlayer
            hasSound={recordingHasSound}
            dataUrl={heard.url}
            label="A button sliding across a page, with a tone"
          />
        )}
      </CatalogSection>
      <CatalogSection id="video-player-loading" title="Still loading">
        <VideoPlayer
          hasSound={recordingHasSound}
          dataUrl={UNREAD_URL}
          label="A recording still arriving"
        />
      </CatalogSection>
      <CatalogSection id="video-player-four-steps" title="Four-step recording">
        <ChapteredPreview
          url={url}
          label="Four-step billing flow"
          marks={FOUR_STEP_MARKS}
          initialTimeMs={6_000}
        />
      </CatalogSection>
      <CatalogSection id="video-player-chaptered" title="Twelve-step chaptered recording">
        <ChapteredPreview
          url={url}
          label="Twelve-step workspace walkthrough"
          marks={TWELVE_STEP_MARKS}
          initialTimeMs={23_000}
          commentTimesMs={TWELVE_STEP_COMMENT_TIMES_MS}
        />
      </CatalogSection>
      <CatalogSection id="video-player-before-after" title="Before and after comparison">
        <BeforeAfterPlayer
          beforeDataUrl={url}
          afterDataUrl={url}
          label="Invite acceptance fix"
          beforeLabel="main"
          afterLabel="this PR"
          marks={BEFORE_AFTER_MARKS}
          place={VIDEO_PLAYER_PLACE.VIEWER}
        />
      </CatalogSection>
    </>
  );
}

export const VIDEO_PLAYER_EXAMPLE: Example = {
  id: "video-player",
  title: "Video player",
  Render: VideoPlayers,
};
