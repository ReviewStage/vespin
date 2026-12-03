/**
 * landing-shot.tsx -- the landing's product shots: a picture or a looping clip of the real app, framed as a window or held in phones.
 */

import { useEffect, useRef } from "react";
import { LandingPhone } from "./landing-devices.js";
import { heldStill } from "./landing-paint.js";

export const LANDING_SHOT = {
  PICTURE: "picture",
  VIDEO: "video",
} as const;

/** What a shot is drawn on behind its window: the page's dark ground, or a light one for a clip shot in light. */
export const LANDING_SHOT_GROUND = {
  DARK: "dark",
  LIGHT: "light",
} as const;

export type LandingShotGround = (typeof LANDING_SHOT_GROUND)[keyof typeof LANDING_SHOT_GROUND];

type LandingShotFrame = {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly label: string;
  readonly ground?: LandingShotGround | undefined;
};

export type LandingShotSource =
  | (LandingShotFrame & { readonly kind: typeof LANDING_SHOT.PICTURE })
  | (LandingShotFrame & { readonly kind: typeof LANDING_SHOT.VIDEO; readonly poster: string });

/**
 * A clip that plays only while it is on screen, so a page of them costs one
 * decoder at a time, and never plays where the reader asked for less motion,
 * where its poster stands still in its place.
 */
function LandingClip({
  shot,
}: {
  shot: LandingShotSource & { readonly kind: typeof LANDING_SHOT.VIDEO };
}): React.JSX.Element {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;

    if (!video || heldStill()) return undefined;

    const watch = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting === true) {
          video.play().catch(() => undefined);

          return;
        }

        video.pause();
      },
      { threshold: 0.35 },
    );

    watch.observe(video);

    return () => watch.disconnect();
  }, []);

  return (
    <video
      ref={ref}
      src={shot.src}
      poster={shot.poster}
      width={shot.width}
      height={shot.height}
      muted
      loop
      playsInline
      preload="metadata"
      tabIndex={-1}
      aria-hidden="true"
    />
  );
}

/** One shot of the app in a window's frame, its words for a reader who cannot see it on the frame. */
export function LandingShot({ shot }: { shot: LandingShotSource }): React.JSX.Element {
  return (
    <div
      className="ui-landing-shot"
      role="img"
      aria-label={shot.label}
      data-ground={shot.ground ?? LANDING_SHOT_GROUND.DARK}
    >
      {shot.kind === LANDING_SHOT.VIDEO ? (
        <LandingClip shot={shot} />
      ) : (
        <img src={shot.src} width={shot.width} height={shot.height} alt="" loading="lazy" />
      )}
    </div>
  );
}

/** Shots of the app on a phone, each in a phone's frame, standing side by side as one set. */
export function LandingShotPhones({
  shots,
}: {
  shots: readonly (LandingShotSource & { readonly kind: typeof LANDING_SHOT.PICTURE })[];
}): React.JSX.Element {
  return (
    <div className="ui-landing-shot-phones">
      {shots.map((shot) => (
        <div key={shot.src} className="ui-landing-shot-phone">
          <LandingPhone label={shot.label}>
            <img
              className="ui-landing-shot-phone-picture"
              src={shot.src}
              width={shot.width}
              height={shot.height}
              alt=""
              loading="lazy"
            />
          </LandingPhone>
        </div>
      ))}
    </div>
  );
}
