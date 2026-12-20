import { PRODUCT_NAME } from "@repo/features/product-name";
import { CardPress, motionHeld, SocialSignInCard, tokenTiming } from "@repo/ui";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { amber, ease, mark, mix } from "./art";
import { currents } from "./currents";
import { eclipse } from "./eclipse";
import { imprint } from "./imprint";
import { gathering, horizon, press, sound } from "./sound";

const STUDIES = {
  eclipse: { paint: eclipse, cue: horizon, hold: 1.97, size: 168 },
  currents: { paint: currents, cue: gathering, hold: 2.36, size: 168 },
  imprint: { paint: imprint, cue: press, hold: 1.96, size: 168 },
} as const;

export const study =
  Object.entries(STUDIES).find(
    ([name]) => name === new URLSearchParams(location.search).get("kinetic"),
  )?.[1] ?? STUDIES.eclipse;

export default function Study({ children }: { children: ReactNode }) {
  const skip = useRef<HTMLButtonElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(true);
  const [entered, setEntered] = useState(false);
  useLayoutEffect(() => {
    const layer = canvas.current;
    const auth = card.current;
    const logo = auth?.querySelector<SVGElement>(".ui-product-mark");
    const c = layer?.getContext("2d");

    if (!playing) return;
    const outline = logo?.querySelector("path")?.getAttribute("d");

    if (!layer || !auth || !logo || !c || !outline) {
      setPlaying(false);

      return;
    }

    const path = new Path2D(outline);
    const timing = tokenTiming(layer, "--ui-duration-showcase", "--ui-motion-pane");

    if (!timing || motionHeld(layer)) {
      setPlaying(false);

      return;
    }

    skip.current?.focus({ preventScroll: true });
    const ink = getComputedStyle(logo).color;
    logo.style.visibility = "hidden";
    let start: number | undefined;
    let ticket = 0;
    let stop: (() => void) | undefined;

    function finish() {
      setPlaying(false);
    }

    function skipOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") finish();
    }

    const paint = (now: number) => {
      if (start === undefined) {
        start = now;

        try {
          stop = sound(study.cue);
        } catch {}
      }

      const t = (now - start) / Number(timing.duration);
      const end = t - study.hold;

      if (end >= 0.72) {
        finish();

        return;
      }

      const dpr = Math.min(2, devicePixelRatio);
      const w = Math.round(innerWidth * dpr);
      const h = Math.round(innerHeight * dpr);

      if (layer.width !== w || layer.height !== h) {
        layer.width = w;
        layer.height = h;
      }

      const scale = Math.min(h, w) / 900;
      const target = logo.getBoundingClientRect();
      const dock = 1 - (1 - ease(0, 0.66, end)) ** 3;
      c.resetTransform();
      c.clearRect(0, 0, w, h);
      c.setTransform(scale, 0, 0, scale, w / 2, h / 2);

      const fade = ease(0.12, 0.62, end);
      c.globalAlpha = 0.64 * ease(0, 0.45, t) * (1 - fade);
      c.fillStyle = "#030407";
      c.fillRect(-w / (2 * scale), -h / (2 * scale), w / scale, h / scale);
      c.globalAlpha = 1;

      if (label.current)
        label.current.style.opacity = String(ease(0.12, 0.4, t) * (1 - ease(-0.12, 0.12, end)));

      if (end <= 0) {
        study.paint({ c, t, path, width: w / scale, size: study.size });
      } else {
        c.save();
        c.translate(
          (((target.x + target.width / 2 - innerWidth / 2) * dpr) / scale) * dock,
          (((target.y + target.height / 2 - innerHeight / 2) * dpr) / scale) * dock,
        );
        const size = mix(study.size, (target.width * dpr) / scale, dock);

        c.globalAlpha = 1 - ease(0.32, 0.42, end);

        if (study === STUDIES.imprint) mark(c, path, size, "#ff992e");
        else amber(c, path, size);
        c.globalAlpha = ease(0.04, 0.42, end);
        mark(c, path, size, ink);
        c.restore();
      }

      auth.style.opacity = String(ease(0.37, 0.64, end));
      ticket = requestAnimationFrame(paint);
    };

    window.addEventListener("keydown", skipOnEscape);
    ticket = requestAnimationFrame(paint);
    auth.style.opacity = "0";

    return () => {
      cancelAnimationFrame(ticket);
      stop?.();
      window.removeEventListener("keydown", skipOnEscape);
      logo.style.visibility = "";
      auth.style.opacity = "";
    };
  }, [playing]);

  if (entered) return children;

  return (
    <>
      <div ref={card} inert={playing}>
        <SocialSignInCard
          title={`Sign in to ${PRODUCT_NAME}`}
          pending={undefined}
          onPress={() => setEntered(true)}
        />
      </div>
      {playing && (
        <div className="fixed inset-0">
          <CardPress
            ref={skip}
            label="Skip introduction"
            aria-keyshortcuts="Escape"
            onPress={() => setPlaying(false)}
          >
            <canvas ref={canvas} className="block h-dvh w-screen" />
            <span
              ref={label}
              className="absolute bottom-ui-24 end-ui-24 rounded-control bg-surface px-ui-12 py-ui-6 text-label text-foreground opacity-0"
            >
              Skip
            </span>
          </CardPress>
        </div>
      )}
    </>
  );
}
