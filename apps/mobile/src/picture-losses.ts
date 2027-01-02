import type { ProductPictureKind } from "@repo/features/analytics";
import {
  PICTURE_FAILURE,
  type PictureFailure,
  type PictureMedia,
} from "@repo/features/picture-failure";

export interface PictureLoss {
  readonly media: PictureMedia;
  readonly kind: ProductPictureKind;
  readonly failure: PictureFailure;
  readonly renews: boolean;
}

interface PictureLossHint {
  readonly mechanism: { readonly type: string; readonly handled: boolean };
  readonly captureContext: {
    readonly level: "warning";
    readonly fingerprint: string[];
    readonly tags: Record<string, string>;
  };
}

interface PictureLossSentry {
  readonly addBreadcrumb: (breadcrumb: {
    readonly category: string;
    readonly level: "warning";
    readonly message: string;
  }) => void;
  readonly captureException: (error: Error, hint: PictureLossHint) => string;
}

interface PictureLossHeard {
  readonly online: () => boolean;
  readonly tell: (loss: PictureLoss) => void;
}

const MECHANISM = { type: "auto.ios.picture_lost", handled: true } as const;

export const UNREACHED: ReadonlySet<PictureFailure> = new Set([
  PICTURE_FAILURE.NETWORK,
  PICTURE_FAILURE.TIMEOUT,
]);

const RENEWABLE: ReadonlySet<PictureFailure> = new Set([
  PICTURE_FAILURE.UNAUTHORIZED,
  PICTURE_FAILURE.UNKNOWN,
]);

export function failureReached(failure: PictureFailure, online: () => boolean): PictureFailure {
  return failure === PICTURE_FAILURE.UNKNOWN && !online() ? PICTURE_FAILURE.NETWORK : failure;
}

function isExpected({ failure, renews }: PictureLoss): boolean {
  return UNREACHED.has(failure) || (renews && RENEWABLE.has(failure));
}

export function pictureLossReporter(sentry: PictureLossSentry): (loss: PictureLoss) => void {
  const captured = new Set<string>();

  return (loss) => {
    const { media, kind, failure } = loss;
    const message = `A picture did not load: ${media}, ${kind}, ${failure}`;
    sentry.addBreadcrumb({ category: "picture", level: "warning", message });

    if (isExpected(loss) || captured.has(message)) return;
    captured.add(message);
    sentry.captureException(new Error(message), {
      mechanism: MECHANISM,
      captureContext: {
        level: "warning",
        fingerprint: ["ios.picture_lost", media, failure],
        tags: { picture_media: media, picture_kind: kind, picture_failure: failure },
      },
    });
  };
}

export function pictureLossesOnce(): (
  id: string,
  loss: PictureLoss,
  heard: PictureLossHeard,
) => void {
  const told = new Set<string>();

  return (id, loss, { online, tell }) => {
    const failure = failureReached(loss.failure, online);
    const key = `${failure} ${String(loss.renews)} ${id}`;

    if (told.has(key)) return;
    told.add(key);
    tell({ ...loss, failure });
  };
}
