import { STANDING_SHARE_SURFACE, type StandingShareSurface } from "@repo/features/voice-wire";

export const SCREEN_SHARE_FAILURE = {
  CANCELED: "canceled",
  OS_BLOCKED: "os-blocked",
  FAILED: "failed",
} as const;

export type ScreenShareFailure = (typeof SCREEN_SHARE_FAILURE)[keyof typeof SCREEN_SHARE_FAILURE];

export const SCREEN_SHARE_STAGE = {
  IDLE: "idle",
  SHARING: "sharing",
} as const;

export type ScreenShareState<Preview> =
  | { readonly stage: typeof SCREEN_SHARE_STAGE.IDLE }
  | {
      readonly stage: typeof SCREEN_SHARE_STAGE.SHARING;
      readonly surface: StandingShareSurface;
      readonly preview: Preview;
    };

export interface ShareTrack {
  contentHint: string;
  stop(): void;
  getSettings(): { readonly displaySurface?: string | undefined };
  addEventListener(type: "ended", listener: () => void): void;
}

export interface CapturedShare<Track extends ShareTrack, Preview> {
  readonly track: Track;
  readonly preview: Preview;
}

interface ShareSender<Track extends ShareTrack> {
  replaceTrack(track: Track | null): Promise<void>;
}

export interface ShareFailed {
  readonly failure: ScreenShareFailure;
  readonly name: string;
}

export interface ScreenShareSeams<Track extends ShareTrack, Preview> {
  readonly capture: () => Promise<CapturedShare<Track, Preview>>;
  readonly sender: () => ShareSender<Track> | undefined;
  readonly onChange: (state: ScreenShareState<Preview>) => void;
  readonly onShared: () => void;
  readonly onStopped: () => void;
  readonly onFailed: (failed: ShareFailed) => void;
}

export interface ScreenShare<Preview> {
  readonly state: () => ScreenShareState<Preview>;
  readonly start: () => void;
  readonly stop: () => void;
}

const NOT_ALLOWED = "NotAllowedError";

const DENIED_BY_SYSTEM = "Permission denied by system";

const UNNAMED_ERROR = "Error";

export function shareFailureOf(cause: unknown): ShareFailed {
  if (!(cause instanceof DOMException)) {
    return { failure: SCREEN_SHARE_FAILURE.FAILED, name: UNNAMED_ERROR };
  }

  const { name, message } = cause;

  if (name !== NOT_ALLOWED) return { failure: SCREEN_SHARE_FAILURE.FAILED, name };

  return {
    failure:
      message === DENIED_BY_SYSTEM
        ? SCREEN_SHARE_FAILURE.OS_BLOCKED
        : SCREEN_SHARE_FAILURE.CANCELED,
    name,
  };
}

const DISPLAY_SURFACE = {
  MONITOR: "monitor",
  BROWSER: "browser",
} as const;

function surfaceOf(track: ShareTrack): StandingShareSurface {
  const surface = track.getSettings().displaySurface;

  if (surface === DISPLAY_SURFACE.MONITOR) return STANDING_SHARE_SURFACE.SCREEN;

  return surface === DISPLAY_SURFACE.BROWSER
    ? STANDING_SHARE_SURFACE.TAB
    : STANDING_SHARE_SURFACE.WINDOW;
}

const CONTENT_HINT_DETAIL = "detail";

const TRACK_ENDED = "ended";

const IDLE: ScreenShareState<never> = { stage: SCREEN_SHARE_STAGE.IDLE };

export function screenShare<Track extends ShareTrack, Preview>(
  seams: ScreenShareSeams<Track, Preview>,
): ScreenShare<Preview> {
  let state: ScreenShareState<Preview> = IDLE;
  let live: Track | undefined;
  let asked = 0;
  let picking = false;

  const set = (next: ScreenShareState<Preview>) => {
    state = next;
    seams.onChange(next);
  };

  const stop = () => {
    asked += 1;
    const track = live;
    live = undefined;

    if (track !== undefined) {
      track.stop();
      seams
        .sender()
        ?.replaceTrack(null)
        .catch(() => undefined);
    }

    if (state.stage === SCREEN_SHARE_STAGE.IDLE) return;
    set(IDLE);
    seams.onStopped();
  };

  const pick = async (ask: number): Promise<CapturedShare<Track, Preview> | ShareFailed> => {
    picking = true;

    try {
      const captured = await seams.capture();

      if (ask !== asked) captured.track.stop();

      return captured;
    } catch (error) {
      return shareFailureOf(error);
    } finally {
      picking = false;
    }
  };

  const begin = async (ask: number) => {
    const captured = await pick(ask);

    if (ask !== asked) return;

    if ("failure" in captured) return seams.onFailed(captured);
    const { track, preview } = captured;
    track.contentHint = CONTENT_HINT_DETAIL;
    track.addEventListener(TRACK_ENDED, stop);
    live = track;

    try {
      await seams.sender()?.replaceTrack(track);
    } catch (error) {
      if (ask !== asked) return;
      stop();

      return seams.onFailed(shareFailureOf(error));
    }

    if (ask !== asked) return;
    set({ stage: SCREEN_SHARE_STAGE.SHARING, surface: surfaceOf(track), preview });
    seams.onShared();
  };

  return {
    state: () => state,
    start: () => {
      if (state.stage !== SCREEN_SHARE_STAGE.IDLE || picking) return;
      asked += 1;
      void begin(asked);
    },
    stop,
  };
}

interface WindowCaptureOptions extends DisplayMediaStreamOptions {
  readonly selfBrowserSurface: "exclude";
}

const WINDOW_CAPTURE: WindowCaptureOptions = {
  video: {
    displaySurface: "window",
    frameRate: { max: 2 },
    width: { max: 1_920 },
    height: { max: 1_080 },
  },
  audio: false,
  selfBrowserSurface: "exclude",
};

export function canShareWindow(): boolean {
  return "mediaDevices" in navigator && "getDisplayMedia" in navigator.mediaDevices;
}

export async function captureWindow(): Promise<CapturedShare<MediaStreamTrack, MediaStream>> {
  const stream = await navigator.mediaDevices.getDisplayMedia(WINDOW_CAPTURE);
  // SAFETY: getDisplayMedia asked for video resolves with exactly one video track (W3C Screen Capture).
  const [track] = stream.getVideoTracks() as [MediaStreamTrack];

  return { track, preview: stream };
}
