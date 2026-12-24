import { MODEL_PROVIDER, MODEL_PROVIDERS, type ModelProvider } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { type PointerEvent, useEffect, useId, useRef, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { HarnessMark } from "../../marks/harness-mark.js";
import { ProductMark } from "../../marks/product-mark.js";
import { heldStill, paintLoop } from "./landing-paint.js";

const MAKER = {
  [MODEL_PROVIDER.ANTHROPIC]: "Claude",
  [MODEL_PROVIDER.OPENAI]: "OpenAI",
  [MODEL_PROVIDER.GOOGLE]: "Gemini",
  [MODEL_PROVIDER.CURSOR]: "Cursor",
} as const satisfies Record<ModelProvider, string>;

const MAKERS = new Intl.ListFormat("en").format(MODEL_PROVIDERS.map((provider) => MAKER[provider]));

const ART = { WIDTH: 960, HEIGHT: 540, X: 480, Y: 242 } as const;

const TRACK = { RADIUS: 432, HALF_WIDTH: 22, FLAT: 0.5 } as const;

const LEAN = 0.62;

const HUB_RADIUS = 32;

const TILE = { SIZE: 60, CORNER: 18, MARK: 24 * 1.15 } as const;

const HUB_MARK = 24;

const SPARK = { COUNT: 7, LENGTH: 0.28, POINTS: 8 } as const;

const SPARKS = Array.from({ length: SPARK.COUNT }, (_, index) => index);

const GLIDE = { FRAME_MS: 16, LONGEST_MS: 48, KEPT: 0.91, STOP: 0.02 } as const;

const NARROWEST_DRAG = 240;

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Beam {
  readonly from: Point;
  readonly bow: Point;
  readonly to: Point;
  readonly near: number;
}

interface Seat {
  readonly provider: ModelProvider;
  readonly number: string;
  readonly near: number;
  readonly scale: number;
  readonly at: Point;
  readonly beam: Beam;
}

interface Drag {
  x: number;
  at: number;
  speed: number;
}

function placed(value: number): string {
  return value.toFixed(1);
}

function pair({ x, y }: Point): string {
  return `${placed(x)} ${placed(y)}`;
}

function shade(near: number, least: number): string {
  return (least + near * (1 - least)).toFixed(3);
}

function beamFrom(from: Point, near: number): Beam {
  const bow = { x: (from.x + ART.X) / 2, y: Math.min(from.y, ART.Y) - 30 - 50 * near };
  const reach = Math.hypot(ART.X - bow.x, ART.Y - bow.y);
  const x = (ART.X - bow.x) / reach;
  const y = (ART.Y - bow.y) / reach;
  const edge = 1 / Math.hypot(x / HUB_RADIUS, y / (HUB_RADIUS * LEAN));

  return { from, bow, to: { x: ART.X - x * edge, y: ART.Y - y * edge }, near };
}

function alongBeam({ from, bow, to }: Beam, t: number): Point {
  const u = 1 - t;

  return {
    x: u * u * from.x + 2 * u * t * bow.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * bow.y + t * t * to.y,
  };
}

function seatsAt(turn: number): readonly Seat[] {
  return MODEL_PROVIDERS.map((provider, index) => {
    const angle = ((90 + (index * 360) / MODEL_PROVIDERS.length + turn) * Math.PI) / 180;
    const near = (Math.sin(angle) + 1) / 2;

    const at = {
      x: ART.X + TRACK.RADIUS * Math.cos(angle),
      y: ART.Y + TRACK.RADIUS * Math.sin(angle) * TRACK.FLAT,
    };

    return {
      provider,
      number: String(index + 1).padStart(2, "0"),
      near,
      scale: 0.62 + near * 0.48,
      at,
      beam: beamFrom(at, near),
    };
  }).toSorted((a, b) => a.at.y - b.at.y);
}

function oval(radius: number): string {
  const arc = `a${radius} ${radius * TRACK.FLAT} 0 1 0`;

  return `M${ART.X - radius} ${ART.Y} ${arc} ${2 * radius} 0 ${arc} ${-2 * radius} 0 Z`;
}

const TRACK_PATH = `${oval(TRACK.RADIUS + TRACK.HALF_WIDTH)} ${oval(TRACK.RADIUS - TRACK.HALF_WIDTH)}`;

function useTurn() {
  const [turn, setTurn] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<Drag | null>(null);
  const glide = useRef(0);

  useEffect(() => () => cancelAnimationFrame(glide.current), []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    cancelAnimationFrame(glide.current);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, at: event.timeStamp, speed: 0 };
    setDragging(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const held = drag.current;

    if (held === null) return;
    const width = Math.max(NARROWEST_DRAG, event.currentTarget.clientWidth);
    const step = ((held.x - event.clientX) * 180) / width;
    held.speed = step / Math.max(8, event.timeStamp - held.at);
    held.x = event.clientX;
    held.at = event.timeStamp;
    setTurn((from) => from + step);
  };

  const onPointerUp = (): void => {
    const held = drag.current;
    drag.current = null;
    setDragging(false);

    if (held === null || heldStill()) return;
    let speed = held.speed * GLIDE.FRAME_MS;
    let last = performance.now();

    const run = (now: number): void => {
      const frames = Math.min(GLIDE.LONGEST_MS, now - last) / GLIDE.FRAME_MS;
      last = now;
      speed *= GLIDE.KEPT ** frames;

      if (Math.abs(speed) < GLIDE.STOP) return;
      const step = speed * frames;
      setTurn((from) => from + step);
      glide.current = requestAnimationFrame(run);
    };

    glide.current = requestAnimationFrame(run);
  };

  return {
    turn,
    dragging,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}

function Sparks({ id, beams }: { id: string; beams: readonly Beam[] }): React.JSX.Element {
  const group = useRef<SVGGElement>(null);
  const latest = useRef(beams);
  latest.current = beams;

  useEffect(() => {
    const root = group.current;

    if (root === null) return undefined;
    const fades = [...root.querySelectorAll("linearGradient")];

    const sparks = [...root.querySelectorAll("path")].map((path, index) => ({
      path,
      fade: fades[index],
      beam: index,
      start: performance.now() / 1000 + Math.random() * 2.5,
      lasts: 1.2,
    }));

    return paintLoop(root, (seconds) => {
      for (const spark of sparks) {
        const done = (seconds - spark.start) / spark.lasts;
        const beam = latest.current[spark.beam % latest.current.length];

        if (done >= 1) {
          spark.beam = Math.floor(Math.random() * latest.current.length);
          spark.start = seconds + 0.3 + Math.random() * 2.2;
          spark.lasts = 0.9 + Math.random() * 0.7;
        }

        if (done < 0 || done >= 1 || beam === undefined) {
          spark.path.setAttribute("opacity", "0");
          continue;
        }

        const head = Math.min(1, done * 1.25);
        const tail = Math.max(0, head - SPARK.LENGTH);

        const points = Array.from({ length: SPARK.POINTS + 1 }, (_, index) =>
          pair(alongBeam(beam, tail + ((head - tail) * index) / SPARK.POINTS)),
        );

        const from = alongBeam(beam, tail);
        const to = alongBeam(beam, head);
        const edge = Math.min(1, done / 0.12, (1 - done) / 0.18);
        spark.path.setAttribute("d", `M${points.join(" L")}`);
        spark.path.setAttribute("opacity", String(edge * (0.35 + beam.near * 0.65)));
        spark.fade?.setAttribute("x1", placed(from.x));
        spark.fade?.setAttribute("y1", placed(from.y));
        spark.fade?.setAttribute("x2", placed(to.x));
        spark.fade?.setAttribute("y2", placed(to.y));
      }
    });
  }, []);

  return (
    <g ref={group}>
      {SPARKS.map((spark) => (
        <g key={spark}>
          <linearGradient id={`${id}-spark-${spark}`} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="currentColor" stopOpacity="0" />
            <stop offset="1" stopColor="currentColor" />
          </linearGradient>
          <path
            fill="none"
            stroke={`url(#${id}-spark-${spark})`}
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0"
          />
        </g>
      ))}
    </g>
  );
}

function BeamLine({ id, beam }: { id: string; beam: Beam }): React.JSX.Element {
  const path = `M${pair(beam.from)} Q${pair(beam.bow)} ${pair(beam.to)}`;

  return (
    <g opacity={shade(beam.near, 0.3)} fill="none" stroke={`url(#${id})`} strokeLinecap="round">
      <linearGradient
        id={id}
        gradientUnits="userSpaceOnUse"
        x1={placed(beam.from.x)}
        y1={placed(beam.from.y)}
        x2={placed(beam.to.x)}
        y2={placed(beam.to.y)}
      >
        <stop offset="0" stopColor="currentColor" stopOpacity="0.07" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0.6" />
      </linearGradient>
      <path d={path} strokeWidth="6" opacity="0.12" />
      <path d={path} strokeWidth="1.4" />
    </g>
  );
}

function Tile({
  seat,
  lift,
  onPoint,
}: {
  seat: Seat;
  lift: string;
  onPoint: (provider: ModelProvider | null) => void;
}): React.JSX.Element {
  return (
    <g
      transform={`translate(${pair(seat.at)}) scale(${seat.scale.toFixed(3)})`}
      opacity={shade(seat.near, 0.35)}
      onPointerEnter={() => onPoint(seat.provider)}
      onPointerLeave={() => onPoint(null)}
    >
      <g transform={`scale(1 ${LEAN})`}>
        <rect
          className="ui-landing-orbit-tile"
          x={-TILE.SIZE / 2}
          y={-TILE.SIZE / 2}
          width={TILE.SIZE}
          height={TILE.SIZE}
          rx={TILE.CORNER}
          filter={`url(#${lift})`}
        />
        <svg
          x={-TILE.MARK / 2}
          y={-TILE.MARK / 2}
          width={TILE.MARK}
          height={TILE.MARK}
          aria-hidden="true"
        >
          <HarnessMark provider={seat.provider} />
        </svg>
      </g>
      <text className="ui-landing-orbit-number" x="40" y="-22">
        {seat.number}
      </text>
    </g>
  );
}

export function OrbitScene(): React.JSX.Element {
  const id = useId();
  const { turn, dragging, handlers } = useTurn();
  const [pointed, setPointed] = useState<ModelProvider | null>(null);
  const seats = seatsAt(turn);
  const named = dragging ? undefined : seats.find(({ provider }) => provider === pointed);

  return (
    <div
      className="ui-landing-scene ui-landing-orbit"
      role="img"
      aria-label={`The marks of ${MAKERS} around a track, each joined to ${PRODUCT_NAME}'s mark at its center`}
      data-dragging={dragging || undefined}
      {...handlers}
    >
      <svg
        className="ui-landing-orbit-art"
        viewBox={`0 0 ${ART.WIDTH} ${ART.HEIGHT}`}
        aria-hidden="true"
      >
        <defs>
          <filter id={`${id}-lift`} x="-60%" y="-60%" width="220%" height="240%">
            <feDropShadow dx="0" dy="6" stdDeviation="8" floodOpacity="0.08" />
            <feDropShadow dx="0" dy="1" stdDeviation="1" floodOpacity="0.06" />
          </filter>
          <linearGradient id={`${id}-track`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ui-landing-orbit-band" stopOpacity="0.35" />
            <stop offset="1" className="ui-landing-orbit-band" />
          </linearGradient>
          <radialGradient id={`${id}-glow`}>
            <stop offset="0" stopColor="currentColor" stopOpacity="0.14" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g transform={`translate(${ART.X} ${ART.Y}) scale(1 ${TRACK.FLAT})`}>
          <circle r={TRACK.RADIUS * 0.55} fill={`url(#${id}-glow)`} />
        </g>
        {[0.2, 0.36].map((share) => (
          <ellipse
            key={share}
            cx={ART.X}
            cy={ART.Y}
            rx={TRACK.RADIUS * share}
            ry={TRACK.RADIUS * share * TRACK.FLAT}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.15"
          />
        ))}
        <path d={TRACK_PATH} fill={`url(#${id}-track)`} fillRule="evenodd" />
        <g transform={`translate(${ART.X} ${ART.Y}) scale(1 ${LEAN})`}>
          <circle className="ui-landing-orbit-halo" r="44" />
          <circle className="ui-landing-orbit-hub" r={HUB_RADIUS} filter={`url(#${id}-lift)`} />
          <svg
            x={-HUB_MARK / 2}
            y={-HUB_MARK / 2}
            width={HUB_MARK}
            height={HUB_MARK}
            aria-hidden="true"
          >
            <ProductMark fill inherit />
          </svg>
        </g>
        {seats.map(({ provider, beam }) => (
          <BeamLine key={provider} id={`${id}-beam-${provider}`} beam={beam} />
        ))}
        <Sparks id={id} beams={seats.map(({ beam }) => beam)} />
        {seats.map((seat) => (
          <Tile key={seat.provider} seat={seat} lift={`${id}-lift`} onPoint={setPointed} />
        ))}
      </svg>
      {named && (
        <span
          className="ui-landing-orbit-name"
          style={cssCustomProperties({
            "--ui-landing-orbit-x": `${(named.at.x / ART.WIDTH) * 100}%`,
            "--ui-landing-orbit-y": `${((named.at.y - (TILE.SIZE / 2) * LEAN * named.scale) / ART.HEIGHT) * 100}%`,
          })}
        >
          {MAKER[named.provider]}
        </span>
      )}
    </div>
  );
}
