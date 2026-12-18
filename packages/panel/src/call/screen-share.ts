import { STANDING_SHARE_SURFACE, type StandingShareSurface } from "@repo/features/voice-wire";

export const SCREEN_SHARE_FAILURE = {
  DENIED: "denied",
  OS_BLOCKED: "os-blocked",
  ENDED: "ended",
  UNSUPPORTED: "unsupported",
} as const;

export type ScreenShareFailure = (typeof SCREEN_SHARE_FAILURE)[keyof typeof SCREEN_SHARE_FAILURE];

export const SCREEN_SHARE_STOPPED_BY = {
  MEMBER: "member",
  OS: "os",
  CALL_END: "call-end",
} as const;

export type ScreenShareStoppedBy =
  (typeof SCREEN_SHARE_STOPPED_BY)[keyof typeof SCREEN_SHARE_STOPPED_BY];

export const SCREEN_SHARE_STAGE = {
  IDLE: "idle",
  STARTING: "starting",
  SHARING: "sharing",
} as const;

export type ScreenShareState<Preview> =
  | { readonly stage: typeof SCREEN_SHARE_STAGE.IDLE }
  | {
      readonly stage: typeof SCREEN_SHARE_STAGE.STARTING;
      readonly surface: StandingShareSurface;
      readonly preview: Preview;
    }
  | {
      readonly stage: typeof SCREEN_SHARE_STAGE.SHARING;
      readonly surface: StandingShareSurface;
      readonly preview: Preview;
      readonly since: number;
    };

export interface ShareTrack {
  contentHint: string;
  readonly readyState: string;
  stop(): void;
  getSettings(): { readonly displaySurface?: string | undefined };
  addEventListener(type: "ended", listener: () => void): void;
  removeEventListener(type: "ended", listener: () => void): void;
}

export interface CapturedShare<Track extends ShareTrack, Preview> {
  readonly track: Track;
  readonly preview: Preview;
}

export interface ShareSender<Track extends ShareTrack> {
  readonly send: (track: Track | null) => Promise<void>;
}

export interface ShareFailed {
  readonly failure: ScreenShareFailure;
  readonly name: string;
}

export interface ScreenShareSeams<Track extends ShareTrack, Preview> {
  readonly capture: () => Promise<CapturedShare<Track, Preview>>;
  readonly sender: () => ShareSender<Track> | undefined;
  readonly now: () => number;
  readonly onChange: (state: ScreenShareState<Preview>) => void;
  readonly onShared: (surface: StandingShareSurface, changed: boolean) => void;
  readonly onStopped: (by: ScreenShareStoppedBy, milliseconds: number) => void;
  readonly onFailed: (failed: ShareFailed) => void;
}

export interface ScreenShare<Preview> {
  readonly state: () => ScreenShareState<Preview>;
  readonly start: () => void;
  readonly change: () => void;
  readonly stop: (by: ScreenShareStoppedBy) => void;
}

const DOM_ERROR = {
  NOT_ALLOWED: "NotAllowedError",
  NOT_READABLE: "NotReadableError",
  ABORT: "AbortError",
  INVALID_STATE: "InvalidStateError",
  NOT_FOUND: "NotFoundError",
  NOT_SUPPORTED: "NotSupportedError",
  OVERCONSTRAINED: "OverconstrainedError",
  INVALID_ACCESS: "InvalidAccessError",
  INVALID_MODIFICATION: "InvalidModificationError",
  OPERATION: "OperationError",
  SECURITY: "SecurityError",
  TYPE: "TypeError",
} as const;

type DomErrorName = (typeof DOM_ERROR)[keyof typeof DOM_ERROR];

const FAILURE_OF_DOM_ERROR: ReadonlyMap<string, ScreenShareFailure> = new Map<
  DomErrorName,
  ScreenShareFailure
>([
  [DOM_ERROR.NOT_ALLOWED, SCREEN_SHARE_FAILURE.DENIED],
  [DOM_ERROR.NOT_READABLE, SCREEN_SHARE_FAILURE.OS_BLOCKED],
  [DOM_ERROR.ABORT, SCREEN_SHARE_FAILURE.OS_BLOCKED],
  [DOM_ERROR.INVALID_STATE, SCREEN_SHARE_FAILURE.ENDED],
  [DOM_ERROR.NOT_FOUND, SCREEN_SHARE_FAILURE.UNSUPPORTED],
  [DOM_ERROR.NOT_SUPPORTED, SCREEN_SHARE_FAILURE.UNSUPPORTED],
  [DOM_ERROR.OVERCONSTRAINED, SCREEN_SHARE_FAILURE.UNSUPPORTED],
  [DOM_ERROR.INVALID_ACCESS, SCREEN_SHARE_FAILURE.UNSUPPORTED],
  [DOM_ERROR.INVALID_MODIFICATION, SCREEN_SHARE_FAILURE.UNSUPPORTED],
  [DOM_ERROR.OPERATION, SCREEN_SHARE_FAILURE.UNSUPPORTED],
  [DOM_ERROR.SECURITY, SCREEN_SHARE_FAILURE.UNSUPPORTED],
  [DOM_ERROR.TYPE, SCREEN_SHARE_FAILURE.UNSUPPORTED],
]);

const DENIED_BY_SYSTEM = "Permission denied by system";

const UNNAMED_ERROR = "Error";

const ENDED_BEFORE_SHARING: ShareFailed = {
  failure: SCREEN_SHARE_FAILURE.ENDED,
  name: DOM_ERROR.INVALID_STATE,
};

export function shareFailureOf(cause: unknown): ShareFailed {
  const name = cause instanceof Error ? cause.name : UNNAMED_ERROR;
  const failure = FAILURE_OF_DOM_ERROR.get(name);

  if (failure === undefined) {
    return { failure: SCREEN_SHARE_FAILURE.UNSUPPORTED, name: UNNAMED_ERROR };
  }

  const blockedBySystem =
    failure === SCREEN_SHARE_FAILURE.DENIED &&
    cause instanceof Error &&
    cause.message === DENIED_BY_SYSTEM;

  return { failure: blockedBySystem ? SCREEN_SHARE_FAILURE.OS_BLOCKED : failure, name };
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

interface HeldTrack<Track extends ShareTrack> {
  readonly track: Track;
  readonly release: () => void;
}

const IDLE: ScreenShareState<never> = { stage: SCREEN_SHARE_STAGE.IDLE };

export function screenShare<Track extends ShareTrack, Preview>(
  seams: ScreenShareSeams<Track, Preview>,
): ScreenShare<Preview> {
  let state: ScreenShareState<Preview> = IDLE;
  let live: HeldTrack<Track> | undefined;
  let asked = 0;
  let picking = false;

  const set = (next: ScreenShareState<Preview>) => {
    state = next;
    seams.onChange(next);
  };

  const detach = () => {
    seams
      .sender()
      ?.send(null)
      .catch(() => undefined);
  };

  const stop = (by: ScreenShareStoppedBy) => {
    asked += 1;
    picking = false;
    const was = state;
    const held = live;
    live = undefined;

    if (held !== undefined) {
      held.release();
      detach();
    }

    if (was.stage === SCREEN_SHARE_STAGE.IDLE) return;
    set(IDLE);

    if (was.stage === SCREEN_SHARE_STAGE.SHARING) {
      seams.onStopped(by, Math.max(0, seams.now() - was.since));
    }
  };

  const hold = (track: Track): HeldTrack<Track> => {
    const ended = () => {
      if (live?.track === track) stop(SCREEN_SHARE_STOPPED_BY.OS);
    };

    track.contentHint = CONTENT_HINT_DETAIL;
    track.addEventListener(TRACK_ENDED, ended);

    return {
      track,
      release: () => {
        track.removeEventListener(TRACK_ENDED, ended);
        track.stop();
      },
    };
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
      if (ask === asked) picking = false;
    }
  };

  const abandon = (ask: number, failed: ShareFailed) => {
    if (ask !== asked) return;
    const held = live;
    live = undefined;
    held?.release();
    detach();
    set(IDLE);
    seams.onFailed(failed);
  };

  const begin = async (ask: number) => {
    const captured = await pick(ask);

    if (ask !== asked) return;

    if ("failure" in captured) return seams.onFailed(captured);
    const surface = surfaceOf(captured.track);
    live = hold(captured.track);
    set({ stage: SCREEN_SHARE_STAGE.STARTING, surface, preview: captured.preview });
    const sender = seams.sender();

    if (sender === undefined) return abandon(ask, ENDED_BEFORE_SHARING);

    try {
      await sender.send(captured.track);
    } catch (error) {
      return abandon(ask, shareFailureOf(error));
    }

    if (ask !== asked) return;

    if (captured.track.readyState === TRACK_ENDED) return abandon(ask, ENDED_BEFORE_SHARING);
    set({
      stage: SCREEN_SHARE_STAGE.SHARING,
      surface,
      preview: captured.preview,
      since: seams.now(),
    });
    seams.onShared(surface, false);
  };

  const swap = async (ask: number) => {
    const captured = await pick(ask);

    if (ask !== asked) return;

    if ("failure" in captured) {
      if (captured.failure !== SCREEN_SHARE_FAILURE.DENIED) seams.onFailed(captured);

      return;
    }

    const sharing = state;
    const sender = seams.sender();

    if (sharing.stage !== SCREEN_SHARE_STAGE.SHARING || sender === undefined) {
      return captured.track.stop();
    }

    const held = hold(captured.track);

    try {
      await sender.send(captured.track);
    } catch (error) {
      held.release();

      if (ask === asked) seams.onFailed(shareFailureOf(error));

      return;
    }

    if (ask !== asked) return held.release();

    if (captured.track.readyState === TRACK_ENDED) {
      held.release();

      return stop(SCREEN_SHARE_STOPPED_BY.OS);
    }

    const replaced = live;
    live = held;
    replaced?.release();
    const surface = surfaceOf(captured.track);
    set({ ...sharing, surface, preview: captured.preview });
    seams.onShared(surface, true);
  };

  return {
    state: () => state,
    start: () => {
      if (state.stage !== SCREEN_SHARE_STAGE.IDLE || picking) return;
      asked += 1;
      void begin(asked);
    },
    change: () => {
      if (state.stage !== SCREEN_SHARE_STAGE.SHARING || picking) return;
      asked += 1;
      void swap(asked);
    },
    stop,
  };
}

interface WindowCaptureOptions extends DisplayMediaStreamOptions {
  readonly selfBrowserSurface: "exclude";
  readonly surfaceSwitching: "include";
  readonly systemAudio: "exclude";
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
  surfaceSwitching: "include",
  systemAudio: "exclude",
};

export function canShareWindow(): boolean {
  return "mediaDevices" in navigator && "getDisplayMedia" in navigator.mediaDevices;
}

export async function captureWindow(): Promise<CapturedShare<MediaStreamTrack, MediaStream>> {
  const stream = await navigator.mediaDevices.getDisplayMedia(WINDOW_CAPTURE);
  const [track] = stream.getVideoTracks();

  if (track === undefined) {
    for (const each of stream.getTracks()) each.stop();
    throw new DOMException("No window was captured.", DOM_ERROR.NOT_FOUND);
  }

  return { track, preview: stream };
}

const SHARE_ENCODING = { maxFramerate: 2, maxBitrate: 600_000 } as const;

interface RtpSender<Track> {
  getParameters(): RTCRtpSendParameters;
  setParameters(parameters: RTCRtpSendParameters): Promise<void>;
  replaceTrack(track: Track | null): Promise<void>;
}

async function capEncodings<Track>(sender: RtpSender<Track>): Promise<void> {
  const parameters = sender.getParameters();

  if (parameters.encodings.length === 0) return;

  await sender
    .setParameters({
      ...parameters,
      encodings: parameters.encodings.map((encoding) => ({ ...encoding, ...SHARE_ENCODING })),
    })
    .catch(() => undefined);
}

export function shareSenderOf<Track extends ShareTrack>(
  sender: RtpSender<Track>,
): ShareSender<Track> {
  let settled: Promise<void> = Promise.resolve();

  return {
    send: (track) => {
      const sent = settled.then(async () => {
        if (track !== null) await capEncodings(sender);
        await sender.replaceTrack(track);
      });

      settled = sent.catch(() => undefined);

      return sent;
    },
  };
}
