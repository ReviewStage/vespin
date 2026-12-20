import { PRODUCT_NAME } from "@repo/features/product-name";
import { CardPress, motionHeld, SocialSignInCard, tokenTiming } from "@repo/ui";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { ease, gilt, grain, mark, mix } from "./art";
import { currents } from "./currents";
import { eclipse } from "./eclipse";
import { imprint } from "./imprint";
import { gathering, horizon, press, sound } from "./sound";

const STUDIES = {
  eclipse: { paint: eclipse, cue: horizon, hold: 2.32, size: 220 },
  currents: { paint: currents, cue: gathering, hold: 2.66, size: 204 },
  imprint: { paint: imprint, cue: press, hold: 1.96, size: 229 },
} as const;

export const study =
  Object.entries(STUDIES).find(
    ([name]) => name === new URLSearchParams(location.search).get("kinetic"),
  )?.[1] ?? STUDIES.eclipse;

export default function Study({ children }: { children: ReactNode }) {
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

    const paper = grain();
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

      if (end < 0.47) {
        study.paint({ c, t, path, width: w / scale, height: h / scale, paper, docking: end > 0 });
      }

      if (end > 0) {
        c.save();
        c.globalCompositeOperation = "destination-out";
        c.globalAlpha = ease(0, 0.47, end);
        c.fillStyle = ink;
        c.fillRect(-w / scale, -h / scale, (2 * w) / scale, (2 * h) / scale);
        c.restore();
        c.save();
        c.translate(
          (((target.x + target.width / 2 - innerWidth / 2) * dpr) / scale) * dock,
          (((target.y + target.height / 2 - innerHeight / 2) * dpr) / scale) * dock,
        );
        const size = mix(study.size, (target.width * dpr) / scale, dock);

        if (study === STUDIES.imprint) mark(c, path, size, "#ed6816");
        else gilt(c, path, size, 1);
        c.globalAlpha = ease(0.04, 0.42, end);
        mark(c, path, size, ink);
        c.restore();
      }

      auth.style.opacity = String(ease(0.27, 0.61, end));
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
          <CardPress label="Skip introduction" onPress={() => setPlaying(false)}>
            <canvas ref={canvas} className="block h-dvh w-screen" />
          </CardPress>
        </div>
      )}
    </>
  );
}
