import { PRODUCT_NAME } from "@repo/features/product-name";
import { THEME } from "@repo/settings";
import { type AnimationEvent, useEffect, useMemo, useRef, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { ProductMark } from "../../marks/product-mark.js";
import { MOTION_TOKEN, milliseconds, motionHeld } from "../../motion-timing.js";
import { type Profile, surfaceAttributes } from "../../tokens/surface.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import {
  FIRST_LAUNCH_LOOK,
  FIRST_LAUNCH_LOOKS,
  type FirstLaunchLook,
} from "./first-launch-look.js";
import { type FirstLaunchSound, playFirstLaunchSound } from "./first-launch-sound.js";

const LEAVE_ANIMATION = {
  ENDED: "ui-first-launch-leave",
  SKIPPED: "ui-first-launch-skip",
} as const;

const LEAVE_ANIMATIONS: readonly string[] = Object.values(LEAVE_ANIMATION);

const SKIP_WORDS = "Skip";

const MOTE_COUNT: Readonly<Record<FirstLaunchLook, number>> = {
  [FIRST_LAUNCH_LOOK.BEAM]: 120,
  [FIRST_LAUNCH_LOOK.BLOOM]: 90,
  [FIRST_LAUNCH_LOOK.RISE]: 100,
};

const TRAVEL_UNIT: Readonly<Record<FirstLaunchLook, { across: string; down: string }>> = {
  [FIRST_LAUNCH_LOOK.BEAM]: { across: "vw", down: "vh" },
  [FIRST_LAUNCH_LOOK.BLOOM]: { across: "vmin", down: "vmin" },
  [FIRST_LAUNCH_LOOK.RISE]: { across: "vw", down: "vh" },
};

interface Mote {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly size: number;
  readonly delay: number;
  readonly life: number;
  readonly glow: number;
  readonly hot: boolean;
}

function seeded(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function between(random: () => number, low: number, high: number): number {
  return low + (high - low) * random();
}

function beamMote(random: () => number): Mote {
  const y = between(random, -4, 78);
  const spread = 6 + y * 0.32;

  return {
    x: 50 + between(random, -spread, spread) * (0.4 + random() * 0.6),
    y,
    dx: between(random, -2.5, 2.5),
    dy: between(random, 6, 16),
    size: between(random, 0.8, 2.6),
    delay: between(random, 0.1, 1.6),
    life: between(random, 1, 1.6),
    glow: between(random, 0.5, 1),
    hot: random() < 0.25,
  };
}

function bloomMote(random: () => number): Mote {
  const angle = random() * Math.PI * 2;
  const reach = between(random, 30, 38);

  return {
    x: 50 + Math.cos(angle) * between(random, 2, 6),
    y: 50 + Math.sin(angle) * between(random, 2, 6),
    dx: Math.cos(angle) * reach,
    dy: Math.sin(angle) * reach,
    size: between(random, 0.8, 2.8),
    delay: between(random, 0.45, 0.55),
    life: between(random, 1.2, 1.7),
    glow: between(random, 0.55, 1),
    hot: random() < 0.3,
  };
}

function riseMote(random: () => number): Mote {
  const x = between(random, 8, 92);
  const toward = 50 - x;

  return {
    x,
    y: between(random, 88, 108),
    dx: toward * between(random, 0.15, 0.45),
    dy: -between(random, 45, 95),
    size: between(random, 0.8, 2.6),
    delay: between(random, 0, 1.3),
    life: between(random, 1.3, 2),
    glow: between(random, 0.5, 1),
    hot: random() < 0.2,
  };
}

const MOTE_OF: Readonly<Record<FirstLaunchLook, (random: () => number) => Mote>> = {
  [FIRST_LAUNCH_LOOK.BEAM]: beamMote,
  [FIRST_LAUNCH_LOOK.BLOOM]: bloomMote,
  [FIRST_LAUNCH_LOOK.RISE]: riseMote,
};

function motesOf(look: FirstLaunchLook): readonly Mote[] {
  const random = seeded(FIRST_LAUNCH_LOOKS.indexOf(look) + 7);

  return Array.from({ length: MOTE_COUNT[look] }, () => MOTE_OF[look](random));
}

interface FirstLaunchProps {
  look: FirstLaunchLook;
  profile: Profile;
  onDone: () => void;
}

export function FirstLaunch({ look, profile, onDone }: FirstLaunchProps): React.JSX.Element {
  const [skipped, setSkipped] = useState(false);
  const [still] = useState(() => motionHeld());
  const motes = useMemo(() => motesOf(look), [look]);
  const root = useRef<HTMLDivElement>(null);
  const sound = useRef<FirstLaunchSound | undefined>(undefined);
  const leaving = useRef(false);

  const skip = () => {
    if (!leaving.current) setSkipped(true);
  };

  useEffect(() => {
    const element = root.current;

    if (element === null || still) return;

    const seconds = (token: string) =>
      milliseconds(getComputedStyle(element).getPropertyValue(token)) / 1000;

    const played = playFirstLaunchSound(look, seconds(MOTION_TOKEN.DURATION_SHOWCASE));

    sound.current = played;

    return () => played.fadeOut(seconds(MOTION_TOKEN.DURATION_SPRING));
  }, [look, still]);

  useEffect(() => {
    if (!skipped || root.current === null) return;
    const exit = getComputedStyle(root.current).getPropertyValue(MOTION_TOKEN.DURATION_EXIT);
    sound.current?.fadeOut(milliseconds(exit) / 1000);
  }, [skipped]);

  useEffect(() => {
    const skipOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();

      if (!leaving.current) setSkipped(true);
    };

    const skipOnPress = () => {
      if (!leaving.current) setSkipped(true);
    };

    window.addEventListener("keydown", skipOnEscape, true);
    window.addEventListener("pointerdown", skipOnPress, true);

    return () => {
      window.removeEventListener("keydown", skipOnEscape, true);
      window.removeEventListener("pointerdown", skipOnPress, true);
    };
  }, []);

  const leaves = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;

    if (event.animationName === LEAVE_ANIMATION.ENDED) leaving.current = true;
  };

  const left = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;

    if (LEAVE_ANIMATIONS.includes(event.animationName)) onDone();
  };

  return (
    <div
      ref={root}
      className="ui-first-launch"
      {...surfaceAttributes(profile, THEME.DARK)}
      data-look={look}
      data-still={still || undefined}
      data-skipped={skipped || undefined}
      onAnimationStart={leaves}
      onAnimationEnd={left}
    >
      <div className="ui-first-launch-light" aria-hidden="true" />
      <div className="ui-first-launch-motes" aria-hidden="true">
        {motes.map((mote, index) => (
          <span
            key={index}
            className="ui-first-launch-mote"
            data-hot={mote.hot || undefined}
            style={cssCustomProperties({
              "--mote-x": `${mote.x}%`,
              "--mote-y": `${mote.y}%`,
              "--mote-dx": `${mote.dx}${TRAVEL_UNIT[look].across}`,
              "--mote-dy": `${mote.dy}${TRAVEL_UNIT[look].down}`,
              "--mote-size": mote.size,
              "--mote-delay": mote.delay,
              "--mote-life": mote.life,
              "--mote-glow": mote.glow,
            })}
          />
        ))}
      </div>
      <div className="ui-first-launch-stage">
        <div className="ui-first-launch-halo" aria-hidden="true" />
        <div className="ui-first-launch-tile" role="img" aria-label={PRODUCT_NAME}>
          <div className="ui-first-launch-glyph">
            <ProductMark fill inherit />
          </div>
          <div className="ui-first-launch-sheen" aria-hidden="true" />
        </div>
      </div>
      <div className="ui-first-launch-skip">
        <Button variant={BUTTON_VARIANT.QUIET} onClick={skip}>
          {SKIP_WORDS}
        </Button>
      </div>
    </div>
  );
}
