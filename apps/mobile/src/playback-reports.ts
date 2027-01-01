import type { PictureFailure } from "@repo/features/picture-failure";
import {
  PLAYBACK_KIND,
  PLAYBACK_PHASE,
  PLAYBACK_TOLD,
  type PlaybackFail,
  type PlaybackTold,
} from "@repo/features/playback-health";
import { UNREACHED } from "./picture-losses.js";

interface PlaybackFailHint {
  readonly mechanism: { readonly type: string; readonly handled: boolean };
  readonly captureContext: {
    readonly level: "warning";
    readonly fingerprint: string[];
    readonly tags: Record<string, string>;
  };
}

interface PlaybackSentry {
  readonly addBreadcrumb: (breadcrumb: {
    readonly category: string;
    readonly level: "warning";
    readonly message: string;
    readonly data?: Record<string, number>;
  }) => void;
  readonly captureException: (error: Error, hint: PlaybackFailHint) => string;
}

const CATEGORY = "playback";

const MECHANISM = { type: "auto.ios.playback", handled: true } as const;

function toldAsPictureLoss({ kind, phase }: PlaybackFail): boolean {
  return kind === PLAYBACK_KIND.VIDEO && phase === PLAYBACK_PHASE.LOAD;
}

export function playbackReporter(sentry: PlaybackSentry): (told: PlaybackTold) => void {
  const captured = new Set<string>();

  return (told) => {
    if (told.told === PLAYBACK_TOLD.END && told.stalls > 0) {
      sentry.addBreadcrumb({
        category: CATEGORY,
        level: "warning",
        message: `Playback stalled: ${told.kind}`,
        data: { stalls: told.stalls, stall_ms: Math.round(told.stallMs) },
      });
    }

    if (told.told !== PLAYBACK_TOLD.FAIL || toldAsPictureLoss(told)) return;
    const { kind, phase, failure } = told;
    const message = `Playback failed: ${kind}, ${phase}, ${failure}`;
    sentry.addBreadcrumb({ category: CATEGORY, level: "warning", message });

    if (UNREACHED.has(failure) || captured.has(message)) return;
    captured.add(message);
    sentry.captureException(new Error(message), {
      mechanism: MECHANISM,
      captureContext: {
        level: "warning",
        fingerprint: ["ios.playback", kind, phase, failure],
        tags: { playback_kind: kind, playback_phase: phase, playback_failure: failure },
      },
    });
  };
}

export function playbackTeller({
  active,
  failureOf,
  tell,
}: {
  readonly active: () => boolean;
  readonly failureOf: (failure: PictureFailure) => PictureFailure;
  readonly tell: (told: PlaybackTold) => void;
}): (told: PlaybackTold) => void {
  return (told) => {
    if (told.told !== PLAYBACK_TOLD.FAIL) tell(told);
    else if (active()) tell({ ...told, failure: failureOf(told.failure) });
  };
}
