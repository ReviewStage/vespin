import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMotionHeld } from "../../use-motion-held.js";

export type MarqueeLogo = {
  name: string;
  svg?: ReactNode;
  src?: string;
  href?: string;
};

export type LogoMarqueeProps = {
  logos: MarqueeLogo[];
  speed?: number;
  direction?: "left" | "right";
  rows?: 1 | 2;
  pauseOnHover?: boolean;
  grayscale?: boolean;
  labels?: "none" | "below" | "beside";
  label?: string;
  className?: string;
};

type Row = {
  logos: MarqueeLogo[];
  dir: 1 | -1;
};

type RowState = {
  x: number;
  v: number;
  w: number;
  drag: null | { id: number; lastX: number; lastT: number; moved: number; captured: boolean };
  seek: number;
};

function initial(name: string) {
  const text = name.trim();

  if (!text) return "?";

  const first =
    typeof Intl !== "undefined" && "Segmenter" in Intl
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
          .segment(text)
          [Symbol.iterator]()
          .next().value?.segment
      : Array.from(text)[0];

  return (first ?? "?").toLocaleUpperCase();
}

function Mark({ logo, named }: { logo: MarqueeLogo; named: boolean }) {
  const [failed, setFailed] = useState(false);

  const mark =
    logo.svg ??
    (logo.src && !failed ? (
      <img src={logo.src} alt="" draggable={false} onError={() => setFailed(true)} />
    ) : null);

  if (!mark && named) return null;

  return (
    <span className="ui-lm__mark" aria-hidden="true">
      {mark ?? <span className="ui-lm__tile">{initial(logo.name)}</span>}
    </span>
  );
}

const mod = (n: number, m: number) => (m > 0 ? ((n % m) + m) % m : 0);
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

export function LogoMarquee({
  logos,
  speed = 40,
  direction = "left",
  rows = 1,
  pauseOnHover = true,
  grayscale = true,
  labels = "none",
  label = "Logos of companies using the product",
  className,
}: LogoMarqueeProps) {
  const root = useRef<HTMLElement>(null);
  const tracks = useRef<(HTMLDivElement | null)[]>([]);
  const sets = useRef<(HTMLUListElement | null)[]>([]);
  const views = useRef<(HTMLDivElement | null)[]>([]);
  const state = useRef<RowState[]>([]);
  const hover = useRef(false);
  const focus = useRef(false);
  const [copies, setCopies] = useState<number[]>([]);
  const held = useMotionHeld();

  const reduced = useSyncExternalStore(
    () => () => undefined,
    () => held,
    () => false,
  );

  const split: Row[] =
    rows === 2 && logos.length > 1
      ? [
          { logos: logos.filter((_, i) => i % 2 === 0), dir: direction === "left" ? 1 : -1 },
          { logos: logos.filter((_, i) => i % 2 === 1), dir: direction === "left" ? -1 : 1 },
        ]
      : [{ logos, dir: direction === "left" ? 1 : -1 }];

  const live = useRef({ speed, pauseOnHover, split });
  live.current = { speed, pauseOnHover, split };

  useEffect(() => {
    if (reduced) return;

    const measure = () => {
      const next = live.current.split.map((_, i) => {
        const set = sets.current[i];
        const view = views.current[i];

        if (!set || !view) return 2;
        const w = set.getBoundingClientRect().width;
        const s = state.current[i] ?? { x: i * w * 0.5, v: 0, w, drag: null, seek: 0 };
        state.current[i] = s;

        if (s.w > 0 && w > 0 && s.w !== w) s.x = (s.x / s.w) * w;
        s.w = w;

        return w > 0 ? Math.ceil(view.clientWidth / w) + 1 : 2;
      });

      setCopies((prev) =>
        prev.length === next.length && prev.every((c, i) => c === next[i]) ? prev : next,
      );
    };

    measure();
    const ro = new ResizeObserver(measure);

    for (const el of [...sets.current, ...views.current]) if (el) ro.observe(el);

    return () => ro.disconnect();
  }, [reduced, split.length, logos, labels]);

  useEffect(() => {
    const el = root.current;

    if (reduced || !el) return;
    let raf = 0;
    let last = 0;
    let visible = false;

    const frame = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      const { speed, pauseOnHover, split } = live.current;
      const stopped = pauseOnHover && (hover.current || focus.current);
      split.forEach((row, i) => {
        const s = state.current[i];
        const track = tracks.current[i];

        if (!s || !track || s.w <= 0) return;

        if (!s.drag) {
          const target = stopped ? 0 : speed * row.dir;
          const fling = Math.abs(s.v - target) > Math.max(120, speed * 2);
          const tau = fling ? 0.55 : stopped ? 0.32 : 0.7;
          s.v += (target - s.v) * (1 - Math.exp(-dt / tau));
          s.x += s.v * dt;

          if (s.seek) {
            const step = s.seek * (1 - Math.exp(-dt / 0.12));
            s.x += step;
            s.seek = Math.abs(s.seek - step) < 0.5 ? 0 : s.seek - step;
          }
        }

        s.x = mod(s.x, s.w);
        track.style.transform = `translate3d(${-s.x}px, 0, 0)`;
      });
      raf = visible ? requestAnimationFrame(frame) : 0;
    };

    const io = new IntersectionObserver((entries) => {
      visible = entries.at(-1)?.isIntersecting === true;

      if (visible && !raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    });

    io.observe(el);

    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [reduced]);

  const onPointerDown = (i: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    const s = state.current[i];

    if (!s || (e.pointerType === "mouse" && e.button !== 0)) return;
    s.drag = { id: e.pointerId, lastX: e.clientX, lastT: e.timeStamp, moved: 0, captured: false };
    s.v = 0;
  };

  const onPointerMove = (i: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    const s = state.current[i];
    const d = s?.drag;

    if (!s || !d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.lastX;
    const dt = Math.max(1, e.timeStamp - d.lastT) / 1000;
    d.moved += Math.abs(dx);

    if (!d.captured && d.moved > 4) {
      d.captured = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.setAttribute("data-dragging", "");
    }

    s.x -= dx;
    s.v = s.v * 0.6 + (-dx / dt) * 0.4;
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
  };

  const onPointerUp = (i: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    const s = state.current[i];
    const d = s?.drag;

    if (!s || !d || d.id !== e.pointerId) return;

    if (e.timeStamp - d.lastT > 80) s.v = 0;
    s.v = clamp(s.v, -2400, 2400);
    s.drag = null;
    e.currentTarget.removeAttribute("data-dragging");

    if (d.captured) {
      const view = e.currentTarget;

      const stop = (ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
      };

      view.addEventListener("click", stop, { capture: true, once: true });
      setTimeout(() => view.removeEventListener("click", stop, { capture: true }), 0);
    }
  };

  const onFocusItem = (i: number) => (e: React.FocusEvent<HTMLElement>) => {
    const s = state.current[i];
    const view = views.current[i];

    if (reduced || !s || !view) return;
    const v = view.getBoundingClientRect();
    const r = e.currentTarget.getBoundingClientRect();
    const pad = Math.min(96, v.width * 0.15);

    if (r.left < v.left + pad) s.seek = r.left - (v.left + pad);
    else if (r.right > v.right - pad) s.seek = r.right - (v.right - pad);
  };

  const item = (logo: MarqueeLogo, i: number, interactive: boolean, index: number) => {
    const body = (
      <>
        <Mark logo={logo} named={labels !== "none"} />
        {labels !== "none" ? (
          <span className="ui-lm__name" title={logo.name}>
            {logo.name}
          </span>
        ) : (
          <span className="ui-lm__sr">{logo.name}</span>
        )}
      </>
    );

    return (
      <li key={`${index}-${logo.name}`} className="ui-lm__item">
        {logo.href ? (
          <a
            className="ui-lm__link"
            href={logo.href}
            draggable={false}
            tabIndex={interactive ? undefined : -1}
            onFocus={interactive ? onFocusItem(i) : undefined}
          >
            {body}
          </a>
        ) : (
          <span className="ui-lm__link">{body}</span>
        )}
      </li>
    );
  };

  const hasLinks = logos.some((l) => l.href);

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const back = e.key === "ArrowLeft";

    if (e.target instanceof HTMLAnchorElement) {
      const list = Array.from(
        e.target.closest("ul")?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [],
      );

      const next = list[list.indexOf(e.target) + (back ? -1 : 1)];

      if (next) {
        e.preventDefault();
        next.focus();
      }

      return;
    }

    if (reduced || e.target !== e.currentTarget) return;
    e.preventDefault();

    for (const s of state.current) if (s) s.seek += back ? -160 : 160;
  };

  if (logos.length === 0) return null;

  const cls = ["ui-lm", className].filter(Boolean).join(" ");

  return (
    <section
      ref={root}
      className={cls}
      aria-label={label}
      tabIndex={!hasLinks && !reduced ? 0 : undefined}
      onKeyDown={onKeyDown}
      data-labels={labels}
      data-grayscale={grayscale || undefined}
      data-static={reduced || undefined}
      onPointerEnter={(e) => {
        if (e.pointerType !== "touch") hover.current = true;
      }}
      onPointerLeave={() => (hover.current = false)}
      onFocus={(e) => (focus.current = e.target.matches(":focus-visible"))}
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
          focus.current = false;
      }}
    >
      {reduced ? (
        <ul className="ui-lm__wrap">{logos.map((l, k) => item(l, 0, true, k))}</ul>
      ) : (
        split.map((row, i) => (
          <div
            key={i}
            ref={(n) => {
              views.current[i] = n;
            }}
            className="ui-lm__row"
            onPointerDown={onPointerDown(i)}
            onPointerMove={onPointerMove(i)}
            onPointerUp={onPointerUp(i)}
            onPointerCancel={onPointerUp(i)}
            onPointerLeave={onPointerUp(i)}
          >
            <div
              ref={(n) => {
                tracks.current[i] = n;
              }}
              className="ui-lm__track"
            >
              {Array.from({ length: Math.max(2, copies[i] ?? 2) }, (_, c) => (
                <ul
                  key={c}
                  ref={
                    c === 0
                      ? (n) => {
                          sets.current[i] = n;
                        }
                      : undefined
                  }
                  className="ui-lm__set"
                  aria-hidden={c > 0 || undefined}
                  inert={c > 0 || undefined}
                >
                  {row.logos.map((l, k) => item(l, i, c === 0, k))}
                </ul>
              ))}
            </div>
          </div>
        ))
      )}
    </section>
  );
}
