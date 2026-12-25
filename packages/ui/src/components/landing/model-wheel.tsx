import {
  CLAUDE_PATH,
  CLAUDE_VIEW_BOX,
  CURSOR_PATH,
  GEMINI_PATH,
  GEMINI_VIEW_BOX,
  OPENAI_PATH,
  OPENAI_VIEW_BOX,
} from "@repo/brand/provider-marks";
import { useEffect, useMemo, useRef } from "react";
import { heldStill } from "./landing-paint.js";

type WheelModel = { name: string; viewBox: string; color: string; d: string };

type ModelWheelProps = {
  models?: WheelModel[];
  hold?: number;
  className?: string;
  label?: string;
};

const CLAUDE = { viewBox: CLAUDE_VIEW_BOX, color: "#D97757", d: CLAUDE_PATH };
const OPENAI = { viewBox: OPENAI_VIEW_BOX, color: "currentColor", d: OPENAI_PATH };
const GEMINI = { viewBox: GEMINI_VIEW_BOX, color: "#8E75B2", d: GEMINI_PATH };
const CURSOR = { viewBox: "0 0 24 24", color: "currentColor", d: CURSOR_PATH };

const defaultModels: WheelModel[] = [
  { name: "Opus 5.6", ...CLAUDE },
  { name: "GPT-6.2 Sol", ...OPENAI },
  { name: "Gemini 4 Neon", ...GEMINI },
  { name: "Sonnet 5.6", ...CLAUDE },
  { name: "Composer 2.5", ...CURSOR },
  { name: "GPT-6.3 Astra", ...OPENAI },
  { name: "Fable 5.2", ...CLAUDE },
  { name: "Gemini 4 Carbon", ...GEMINI },
];

const ROW = 44;
const STEP = 20;
const RADIUS = ROW / 2 / Math.tan(((STEP / 2) * Math.PI) / 180);
const VISIBLE = 4;

export function ModelWheel({
  models: given = defaultModels,
  hold = 1500,
  className,
  label = "AI models on a turning wheel, one after another lands in the middle",
}: ModelWheelProps): React.JSX.Element {
  const models = useMemo(() => {
    const base = given.length ? given : defaultModels;

    return Array.from({ length: Math.ceil(7 / base.length) }, () => base).flat();
  }, [given]);

  const root = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const el = root.current;

    if (!el) return;
    const n = models.length;
    let offset = 0;

    const place = () => {
      rows.current.forEach((row, i) => {
        if (!row) return;
        let rel = (((i - offset) % n) + n) % n;

        if (rel > n / 2) rel -= n;
        const angle = rel * STEP;
        const hidden = Math.abs(rel) > VISIBLE;
        row.style.transform = `translateZ(${-RADIUS}px) rotateX(${-angle}deg) translateZ(${RADIUS}px)`;
        row.style.opacity = hidden
          ? "0"
          : String(Math.max(0, Math.cos((angle * Math.PI) / 180)) ** 1.6);
        const active = Math.abs(rel) < 0.5;

        if (active && !row.hasAttribute("data-active")) {
          el.style.setProperty(
            "--ui-mw-fill-w",
            `${(row.querySelector(".ui-mw-label")?.getBoundingClientRect().width ?? 0) + 28}px`,
          );
        }

        row.toggleAttribute("data-active", active);
      });
    };

    place();

    const still = heldStill();

    let vel = 0;
    let target = 0;
    let stiffness = 0;
    let damping = 0;
    let frame = 0;
    let last = 0;
    let timer = 0;
    let visible = false;
    let hovered = false;
    let drag: { y: number; offset: number; t: number } | null = null;

    const spring = (k: number, ratio: number) => {
      stiffness = k;
      damping = 2 * Math.sqrt(k) * ratio;
    };

    const loop = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;

      if (!drag) {
        const force = stiffness * (target - offset) - damping * vel;
        vel += force * dt;
        offset += vel * dt;

        if (Math.abs(target - offset) < 0.0005 && Math.abs(vel) < 0.01) {
          offset = target = ((target % n) + n) % n;
          vel = 0;
          place();
          frame = 0;
          schedule();

          return;
        }
      }

      place();
      frame = requestAnimationFrame(loop);
    };

    const run = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(loop);
    };

    const schedule = () => {
      window.clearTimeout(timer);

      if (still || !visible || hovered || drag) return;
      timer = window.setTimeout(() => {
        target = Math.round(offset) - 1;
        spring(70, 0.66);
        run();
      }, hold);
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      window.clearTimeout(timer);
      el.setPointerCapture(e.pointerId);
      el.setAttribute("data-dragging", "");
      drag = { y: e.clientY, offset, t: performance.now() };
      vel = 0;
      run();
    };

    const onMove = (e: PointerEvent) => {
      if (!drag) return;

      if (e.buttons === 0) return onUp();
      const now = performance.now();
      const raw = drag.offset + (drag.y - e.clientY) / ROW;

      const next = raw - Math.sin(2 * Math.PI * raw) * 0.07;

      const instant = (next - offset) / Math.max(0.008, (now - drag.t) / 1000);
      vel = vel * 0.6 + instant * 0.4;
      offset = next;
      drag.t = now;
    };

    const onUp = () => {
      if (!drag) return;
      drag = null;
      el.removeAttribute("data-dragging");

      if (still) {
        offset = target = ((Math.round(offset) % n) + n) % n;
        vel = 0;
        cancelAnimationFrame(frame);
        frame = 0;
        place();

        return;
      }

      target = Math.round(offset + vel * 0.22);
      spring(140, 0.68);
      run();
    };

    const io = new IntersectionObserver(([e]) => {
      visible = e?.isIntersecting ?? false;

      if (visible) schedule();
      else window.clearTimeout(timer);
    });

    io.observe(el);

    const enter = () => {
      hovered = true;
      window.clearTimeout(timer);
    };

    const leave = () => {
      hovered = false;
      schedule();
    };

    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);

    el.addEventListener("lostpointercapture", onUp);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("blur", onUp);

    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("lostpointercapture", onUp);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("blur", onUp);
    };
  }, [models, hold]);

  return (
    <div
      ref={root}
      className={["ui-mw", className].filter(Boolean).join(" ")}
      role="img"
      aria-label={label}
    >
      <div className="ui-mw-fill" aria-hidden="true" />
      <div className="ui-mw-drum" aria-hidden="true">
        {models.map((m, i) => (
          <div
            key={`${m.name}:${i}`}
            ref={(node) => {
              rows.current[i] = node;
            }}
            className="ui-mw-row"
          >
            <span className="ui-mw-label">
              <svg viewBox={m.viewBox} aria-hidden="true">
                <path d={m.d} fill={m.color} />
              </svg>
              {m.name}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
