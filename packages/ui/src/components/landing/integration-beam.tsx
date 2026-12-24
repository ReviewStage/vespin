import {
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { MOTION_TOKEN, motionHeld } from "../../motion-timing.js";

export type BeamTool = {
  name: string;
  logo: ReactNode;
};

type BeamCenter = {
  name: string;
  logo: ReactNode;
};

export type IntegrationBeamProps = {
  left: readonly BeamTool[];
  right: readonly BeamTool[];
  center: BeamCenter;
};

const TRAVEL = 1500;
const STAGGER = 280;
const REST = 1500;
const MORPH = 460;
const FLASH = 1400;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

const easeOut = (t: number) => 1 - (1 - t) ** 5;
const easeInOut = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type Point = { x: number; y: number };

type Curve = number[];

export function IntegrationBeam({ left, right, center }: IntegrationBeamProps): React.JSX.Element {
  const uid = `ui-beam${useId().replace(/[^a-zA-Z0-9_-]/gu, "")}`;
  const tools = [...left, ...right];
  const n = tools.length;
  const nLeft = left.length;

  const [off, setOff] = useState<ReadonlySet<number>>(() => new Set());
  const [focus, setFocus] = useState<number | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [announce, setAnnounce] = useState("");

  const rootRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const centerRef = useRef<HTMLDivElement>(null);
  const centerRingRef = useRef<HTMLSpanElement>(null);
  const toolRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const ringRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const lineRefs = useRef<(SVGPathElement | null)[]>([]);
  const pulseRefs = useRef<(SVGGElement | null)[]>([]);
  const gradRefs = useRef<(SVGLinearGradientElement | null)[]>([]);
  const flashTimer = useRef(0);
  const offRef = useRef(off);
  offRef.current = off;

  const connected = n - off.size;
  const status = connected === 0 ? "All paused" : syncing ? "Syncing…" : `${connected} connected`;

  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    const scene = sceneRef.current;
    const svg = svgRef.current;
    const hub = centerRef.current;

    if (!root || !scene || !svg || !hub) return;
    const reduce = motionHeld();
    const landing = getComputedStyle(root).getPropertyValue(MOTION_TOKEN.EASE_EXIT).trim();

    let shown: Curve[] = [];
    let from: Curve[] = [];
    let to: Curve[] = [];
    let morphStart = 0;
    let lastPos: Point[] | null = null;
    let lastStack: boolean | null = null;
    const lengths: number[] = [];

    const centerOf = (el: HTMLElement): Point => ({
      x: el.offsetLeft + el.offsetWidth / 2,
      y: el.offsetTop + el.offsetHeight / 2,
    });

    const curve = (a: Point, b: Point, stack: boolean): Curve => {
      if (stack) {
        const my = (a.y + b.y) / 2;

        return [a.x, a.y, a.x, my, b.x, my, b.x, b.y];
      }

      const mx = (a.x + b.x) / 2;

      return [a.x, a.y, mx, a.y, mx, b.y, b.x, b.y];
    };

    const draw = (curves: Curve[]) => {
      shown = curves;
      curves.forEach((c, i) => {
        const d = `M${c[0]} ${c[1]}C${c[2]} ${c[3]} ${c[4]} ${c[5]} ${c[6]} ${c[7]}`;
        const line = lineRefs.current[i];

        if (!line) return;
        line.setAttribute("d", d);
        pulseRefs.current[i]?.querySelectorAll("path").forEach((p) => {
          p.setAttribute("d", d);
        });
        lengths[i] = line.getTotalLength();
      });
    };

    const measure = () => {
      svg.setAttribute("viewBox", `0 0 ${root.clientWidth} ${root.clientHeight}`);
      const stack = getComputedStyle(scene).getPropertyValue("--ui-beam-stack").trim() === "1";
      const tiles = toolRefs.current.slice(0, n).filter((el) => el !== null);

      if (tiles.length !== n) return;
      const els = [...tiles, hub];
      const pos = els.map(centerOf);
      const c = centerOf(hub);

      const target = tiles
        .map(centerOf)
        .map((p, i) => (i < nLeft ? curve(p, c, stack) : curve(c, p, stack)));

      const before = lastPos;

      if (before && lastStack !== null && stack !== lastStack && !reduce) {
        els.forEach((el, i) => {
          const was = before[i];
          const now = pos[i];

          if (!was || !now) return;
          const dx = was.x - now.x;
          const dy = was.y - now.y;

          if (dx || dy)
            el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
              duration: MORPH,
              easing: EASE,
            });
        });
        from = shown.length === n ? shown : target;
        to = target;
        morphStart = performance.now();
        kick();
      } else if (morphStart) {
        to = target;
      } else {
        draw(target);
      }

      lastPos = pos;
      lastStack = stack;
    };

    const pulseStart: (number | null)[] = Array(n).fill(null);
    let queue: { beam: number; at: number }[] = [];
    let nextCycle = 0;
    let syncFrom = 0;
    let syncTo = 0;
    let wasSyncing = false;
    let visible = false;
    let raf = 0;

    const hide = (i: number) => {
      pulseStart[i] = null;
      const g = pulseRefs.current[i];

      if (g) g.style.opacity = "0";
    };

    const ring = (el: HTMLElement | null | undefined) =>
      el?.animate(
        [
          { opacity: 0, transform: "scale(0.96)" },
          { opacity: 1, transform: "scale(1)", offset: 0.3 },
          { opacity: 0, transform: "scale(1.14)" },
        ],
        { duration: 760, easing: landing },
      );

    const planCycle = (now: number) => {
      const ins = Array.from({ length: nLeft }, (_, i) => i).filter((i) => !offRef.current.has(i));

      const outs = Array.from({ length: n - nLeft }, (_, i) => nLeft + i).filter(
        (i) => !offRef.current.has(i),
      );

      if (!ins.length && !outs.length) {
        nextCycle = now + REST;

        return;
      }

      const t0 = now;
      const tOut = ins.length ? t0 + TRAVEL : t0;
      queue = [
        ...ins.map((beam, k) => ({ beam, at: t0 + k * STAGGER })),
        ...outs.map((beam, k) => ({ beam, at: tOut + k * STAGGER })),
      ];
      const end = Math.max(...queue.map((q) => q.at)) + TRAVEL;
      syncFrom = ins.length ? tOut : t0;
      syncTo = end;
      nextCycle = end + REST;
    };

    const paint = (i: number, t: number) => {
      const line = lineRefs.current[i];
      const g = pulseRefs.current[i];
      const grad = gradRefs.current[i];

      if (!line || !g || !grad) return;
      const L = lengths[i] || 0;
      const seg = Math.min(84, L * 0.42);
      const head = easeInOut(t) * (L + seg);
      g.querySelectorAll("path").forEach((p) => {
        p.style.strokeDasharray = `${seg} ${L + seg}`;
        p.style.strokeDashoffset = `${seg - head}`;
      });
      const a = line.getPointAtLength(Math.max(0, Math.min(L, head - seg)));
      const b = line.getPointAtLength(Math.max(0, Math.min(L, head)));
      grad.setAttribute("x1", `${a.x}`);
      grad.setAttribute("y1", `${a.y}`);
      grad.setAttribute("x2", `${b.x + (b.x === a.x && b.y === a.y ? 0.01 : 0)}`);
      grad.setAttribute("y2", `${b.y}`);
      g.style.opacity = "1";
    };

    const frame = (now: number) => {
      raf = 0;

      if (morphStart) {
        const t = Math.min(1, (now - morphStart) / MORPH);
        const e = easeOut(t);
        draw(
          to.map((c, i) => c.map((v, k) => (from[i]?.[k] ?? v) + (v - (from[i]?.[k] ?? v)) * e)),
        );

        if (t >= 1) morphStart = 0;
      }

      if (visible && !reduce) {
        if (now >= nextCycle) planCycle(now);
        queue = queue.filter((q) => {
          if (q.at > now) return true;

          if (!offRef.current.has(q.beam) && pulseStart[q.beam] === null) pulseStart[q.beam] = q.at;

          return false;
        });

        for (let i = 0; i < n; i++) {
          const start = pulseStart[i];

          if (start === null || start === undefined) continue;

          if (offRef.current.has(i)) {
            hide(i);
            continue;
          }

          const t = (now - start) / TRAVEL;

          if (t >= 1) {
            hide(i);
            ring(i < nLeft ? centerRingRef.current : ringRefs.current[i]);
            continue;
          }

          paint(i, t);
        }

        const isSyncing = now >= syncFrom && now < syncTo;

        if (isSyncing !== wasSyncing) {
          wasSyncing = isSyncing;
          setSyncing(isSyncing);
        }
      }

      if (morphStart || (visible && !reduce)) raf = requestAnimationFrame(frame);
    };

    const kick = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);

    const io =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver((entries) => {
            visible = entries.at(-1)?.isIntersecting ?? false;

            if (visible) {
              nextCycle = performance.now() + 400;
              kick();
            } else {
              queue = [];

              for (let i = 0; i < n; i++) hide(i);
              syncTo = 0;
              wasSyncing = false;
              setSyncing(false);
            }
          });

    io?.observe(root);

    return () => {
      ro.disconnect();
      io?.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [n, nLeft]);

  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  const toggle = (t: BeamTool, i: number) => {
    const pausing = !off.has(i);
    const next = new Set(off);

    if (pausing) next.add(i);
    else next.delete(i);
    setOff(next);
    setAnnounce(
      `${t.name} ${pausing ? "paused" : "connected"}. ${n - next.size} of ${n} connected.`,
    );
    setFlash(i);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), FLASH);
  };

  const onEnter = (i: number) => (e: PointerEvent) => {
    if (e.pointerType === "mouse") setFocus(i);
  };

  const onFocus = (i: number) => (e: FocusEvent<HTMLButtonElement>) => {
    if (e.currentTarget.matches(":focus-visible")) setFocus(i);
  };

  const tile = (t: BeamTool, i: number) => (
    <button
      key={t.name}
      ref={(el) => {
        toolRefs.current[i] = el;
      }}
      type="button"
      className="ui-beam__tool"
      aria-pressed={!off.has(i)}
      aria-label={`${t.name}, ${off.has(i) ? "paused" : "connected"}`}
      data-off={off.has(i) || undefined}
      data-tip={focus === i || flash === i || undefined}
      onClick={() => toggle(t, i)}
      onPointerEnter={onEnter(i)}
      onPointerLeave={() => setFocus(null)}
      onFocus={onFocus(i)}
      onBlur={() => setFocus(null)}
    >
      <span
        className="ui-beam__ring"
        ref={(el) => {
          ringRefs.current[i] = el;
        }}
      />
      <span className="ui-beam__logo" aria-hidden="true">
        {t.logo}
      </span>
      <span className="ui-beam__tip" aria-hidden="true">
        {t.name}
        {off.has(i) && <span className="ui-beam__tip-state"> · Paused</span>}
      </span>
    </button>
  );

  return (
    // biome-ignore lint/a11y/useSemanticElements: the scene holds beams and their pause presses, not a form's fields, so it is no `<fieldset>`.
    <div
      ref={rootRef}
      className="ui-beam"
      role="group"
      aria-label={`${center.name} connected to ${tools.map((t) => t.name).join(", ")}`}
      data-focus={focus !== null || undefined}
    >
      <svg ref={svgRef} className="ui-beam__beams" aria-hidden="true">
        <defs>
          <filter
            id={`${uid}-blur`}
            filterUnits="userSpaceOnUse"
            x="-100"
            y="-100"
            width="10000"
            height="10000"
          >
            <feGaussianBlur stdDeviation="3" />
          </filter>
          {tools.map((t, i) => (
            <linearGradient
              key={t.name}
              id={`${uid}-g${i}`}
              gradientUnits="userSpaceOnUse"
              ref={(el) => {
                gradRefs.current[i] = el;
              }}
            >
              <stop offset="0" className="ui-beam__stop-tail" />
              <stop offset="0.6" className="ui-beam__stop-mid" />
              <stop offset="1" className="ui-beam__stop-head" />
            </linearGradient>
          ))}
        </defs>
        {tools.map((t, i) => (
          <path
            key={t.name}
            className="ui-beam__line"
            data-off={off.has(i) || undefined}
            data-focus={focus === i || undefined}
            ref={(el) => {
              lineRefs.current[i] = el;
            }}
          />
        ))}
        {tools.map((t, i) => (
          <g
            key={t.name}
            className="ui-beam__pulse"
            data-focus={focus === i || undefined}
            ref={(el) => {
              pulseRefs.current[i] = el;
            }}
          >
            <path
              className="ui-beam__glow"
              stroke={`url(#${uid}-g${i})`}
              filter={`url(#${uid}-blur)`}
            />
            <path className="ui-beam__core" stroke={`url(#${uid}-g${i})`} />
          </g>
        ))}
      </svg>

      <div ref={sceneRef} className="ui-beam__scene">
        <div className="ui-beam__group ui-beam__group--in">{left.map((t, i) => tile(t, i))}</div>

        <div
          ref={centerRef}
          className="ui-beam__center"
          data-syncing={(syncing && connected > 0) || undefined}
        >
          <span className="ui-beam__ring ui-beam__ring--center" ref={centerRingRef} />
          <span className="ui-beam__mark" aria-hidden="true">
            {center.logo}
          </span>
          <span className="ui-beam__chip">
            <span className="ui-beam__chip-inner">
              <span className="ui-beam__dot" data-idle={connected === 0 || undefined} />
              <span className="ui-beam__status" key={status}>
                {status}
              </span>
            </span>
          </span>
        </div>

        <div className="ui-beam__group ui-beam__group--out">
          {right.map((t, i) => tile(t, nLeft + i))}
        </div>
      </div>

      <span className="ui-visually-hidden" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}
