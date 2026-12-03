/**
 * landing-shot.tsx -- the landing's product shots: a picture or a looping clip of the real app, framed as a window or held in phones.
 */

import { useEffect, useRef, useState } from "react";
import { PauseIcon, PlayIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_VARIANT, IconButton } from "../button/button.js";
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

type LandingShotGround = (typeof LANDING_SHOT_GROUND)[keyof typeof LANDING_SHOT_GROUND];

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

/** Starts a clip, a refusal (a browser that allows no autoplay) leaving its poster standing. */
function playClip(video: HTMLVideoElement): void {
  video.play().catch(() => undefined);
}

/**
 * A clip that plays only while it is on screen, so a page of them costs one
 * decoder at a time, and never on its own where the reader asked for less
 * motion, where its poster stands still in its place. Its button pauses and
 * plays it from the keyboard or a press, and a pause the reader chose holds
 * as it scrolls back into view; the press only says which the reader wants,
 * and the effect it reruns starts or stops the clip.
 */
function LandingClip({
  shot,
}: {
  shot: LandingShotSource & { readonly kind: typeof LANDING_SHOT.VIDEO };
}): React.JSX.Element {
  const ref = useRef<HTMLVideoElement>(null);
  const onScreen = useRef(false);
  const [held, setHeld] = useState(heldStill);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const video = ref.current;

    if (!video) return undefined;

    const shown = (): void => setPlaying(!video.paused);

    const watch = new IntersectionObserver(
      ([entry]) => {
        onScreen.current = entry?.isIntersecting === true;

        if (!onScreen.current) video.pause();
        else if (!held) playClip(video);
      },
      { threshold: 0.35 },
    );

    video.addEventListener("play", shown);
    video.addEventListener("pause", shown);
    watch.observe(video);

    if (held) video.pause();
    else if (onScreen.current) playClip(video);

    return () => {
      watch.disconnect();
      video.removeEventListener("play", shown);
      video.removeEventListener("pause", shown);
    };
  }, [held]);

  return (
    <>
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
      <span className="ui-landing-shot-toggle">
        <IconButton
          variant={BUTTON_VARIANT.OUTLINE}
          icon={playing ? <PauseIcon /> : <PlayIcon />}
          label={playing ? "Pause the demo" : "Play the demo"}
          onClick={() => setHeld(playing)}
        />
      </span>
    </>
  );
}

/** One shot of the app in a window's frame, named for a reader who cannot see it. */
export function LandingShot({ shot }: { shot: LandingShotSource }): React.JSX.Element {
  return (
    <figure
      className="ui-landing-shot"
      aria-label={shot.label}
      data-ground={shot.ground ?? LANDING_SHOT_GROUND.DARK}
    >
      {shot.kind === LANDING_SHOT.VIDEO ? (
        <LandingClip shot={shot} />
      ) : (
        <img
          src={shot.src}
          width={shot.width}
          height={shot.height}
          alt={shot.label}
          loading="lazy"
        />
      )}
    </figure>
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
