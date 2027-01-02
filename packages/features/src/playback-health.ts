import { type PictureFailure, pictureFailureOf } from "./picture-failure.js";

export const PLAYBACK_KIND = {
  VIDEO: "video",
  AUDIO_CLIP: "audio_clip",
  VOICE_SAMPLE: "voice_sample",
} as const;

export type PlaybackKind = (typeof PLAYBACK_KIND)[keyof typeof PLAYBACK_KIND];

export const PLAYBACK_PHASE = {
  LOAD: "load",
  PLAY: "play",
} as const;

type PlaybackPhase = (typeof PLAYBACK_PHASE)[keyof typeof PLAYBACK_PHASE];

export const PLAYBACK_STATE = {
  LOADING: "loading",
  READY: "ready",
  FAILED: "failed",
} as const;

export type PlaybackState = (typeof PLAYBACK_STATE)[keyof typeof PLAYBACK_STATE];

export const PLAYBACK_TOLD = {
  READY: "ready",
  END: "end",
  FAIL: "fail",
} as const;

export type PlaybackTold =
  | {
      readonly told: typeof PLAYBACK_TOLD.READY;
      readonly kind: PlaybackKind;
      readonly bufferMs: number;
    }
  | {
      readonly told: typeof PLAYBACK_TOLD.END;
      readonly kind: PlaybackKind;
      readonly stalls: number;
      readonly stallMs: number;
    }
  | {
      readonly told: typeof PLAYBACK_TOLD.FAIL;
      readonly kind: PlaybackKind;
      readonly phase: PlaybackPhase;
      readonly failure: PictureFailure;
    };

export type PlaybackFail = Extract<PlaybackTold, { readonly told: typeof PLAYBACK_TOLD.FAIL }>;

export interface PlaybackHeard {
  readonly state: PlaybackState;
  readonly playing: boolean;
  readonly words?: string | undefined;
}

export interface PlaybackWatch {
  readonly heard: (heard: PlaybackHeard) => void;
  readonly sought: () => void;
  readonly away: () => void;
  readonly end: () => void;
}

interface Play {
  stalls: number;
  stallMs: number;
  waiting: { readonly since: number; readonly stalled: boolean } | undefined;
}

const SEEK_WAIT_MS = 1000;

export function playbackWatch(
  kind: PlaybackKind,
  tell: (told: PlaybackTold) => void,
  now: () => number = () => performance.now(),
): PlaybackWatch {
  const askedAt = now();
  let timingLoad = true;
  let loaded = false;
  let over = false;
  let soughtAt: number | undefined;
  let play: Play | undefined;

  const endWait = () => {
    if (play?.waiting === undefined) return;

    if (play.waiting.stalled) play.stallMs += now() - play.waiting.since;
    play.waiting = undefined;
  };

  const endPlay = () => {
    endWait();

    if (play === undefined) return;
    const { stalls, stallMs } = play;
    play = undefined;
    tell({ told: PLAYBACK_TOLD.END, kind, stalls, stallMs });
  };

  const wait = () => {
    if (play === undefined || play.waiting !== undefined) return;
    const since = now();
    const stalled = soughtAt === undefined || since - soughtAt > SEEK_WAIT_MS;

    if (stalled) play.stalls += 1;
    play.waiting = { since, stalled };
  };

  const run = (playing: boolean) => {
    if (!loaded) {
      loaded = true;

      if (timingLoad) tell({ told: PLAYBACK_TOLD.READY, kind, bufferMs: now() - askedAt });
    }

    const waited = play?.waiting !== undefined;
    endWait();

    if (playing) play ??= { stalls: 0, stallMs: 0, waiting: undefined };
    else if (!waited) endPlay();
  };

  return {
    heard: ({ state, playing, words }) => {
      if (over) return;

      if (state === PLAYBACK_STATE.LOADING) wait();
      else if (state === PLAYBACK_STATE.READY) run(playing);
      else {
        endPlay();
        over = true;
        tell({
          told: PLAYBACK_TOLD.FAIL,
          kind,
          phase: loaded ? PLAYBACK_PHASE.PLAY : PLAYBACK_PHASE.LOAD,
          failure: pictureFailureOf(words),
        });
      }
    },
    sought: () => {
      soughtAt = now();
    },
    away: () => {
      timingLoad = false;
      endPlay();
    },
    end: () => {
      endPlay();
      over = true;
    },
  };
}
