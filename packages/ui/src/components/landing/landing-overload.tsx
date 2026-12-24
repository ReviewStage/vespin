import { useId } from "react";

const SCENE = { WIDTH: 360, HEIGHT: 240 } as const;

const WINDOW = { WIDTH: 380, HEIGHT: 300, RADIUS: 6, STEP: 95 } as const;

const OVERLOAD_WINDOWS = [
  { id: "back", x: 30, y: 68 },
  { id: "middle", x: 125, y: 56 },
  { id: "front", x: 220, y: 44 },
] as const;

type OverloadWindow = (typeof OVERLOAD_WINDOWS)[number];

const FRONT = "front";

const LIGHTS = [14, 24, 34] as const;

const PLACEHOLDERS = [
  { x: 12, y: 36, width: 30, height: 30, radius: 4 },
  { x: 52, y: 38, width: 100, height: 6, radius: 2 },
  { x: 52, y: 46, width: 100, height: 6, radius: 2 },
  { x: 52, y: 54, width: 35, height: 6, radius: 2 },
  { x: 12, y: 72, width: 140, height: 6, radius: 2 },
  { x: 12, y: 80, width: 140, height: 6, radius: 2 },
  { x: 12, y: 88, width: 55, height: 6, radius: 2 },
] as const;

function outline({ id, x, y }: OverloadWindow): string {
  const { RADIUS } = WINDOW;
  const end = id === FRONT ? SCENE.WIDTH - x : WINDOW.STEP;

  return `M0 ${SCENE.HEIGHT - y}V${RADIUS}A${RADIUS} ${RADIUS} 0 0 1 ${RADIUS} 0H${end}`;
}

function Lights(): React.JSX.Element {
  return (
    <>
      {LIGHTS.map((cx) => (
        <circle key={cx} cx={cx} cy="14" r="3" />
      ))}
    </>
  );
}

function BrowserWindow({
  place,
  paint,
}: {
  place: OverloadWindow;
  paint: (name: string) => string;
}): React.JSX.Element {
  return (
    <g
      className="ui-landing-overload-window"
      data-front={place.id === FRONT ? "true" : undefined}
      transform={`translate(${place.x} ${place.y})`}
    >
      <g className="ui-landing-overload-lit" filter={paint("blur")}>
        <ellipse cx="70" cy="8" rx="90" ry="14" fill={paint("glow-across")} />
        <ellipse cx="8" cy="96" rx="14" ry="90" fill={paint("glow-down")} />
      </g>
      <rect
        className="ui-landing-overload-frame"
        width={WINDOW.WIDTH}
        height={WINDOW.HEIGHT}
        rx={WINDOW.RADIUS}
      />
      <g className="ui-landing-overload-lights">
        <Lights />
      </g>
      <rect className="ui-landing-overload-page" x="4" y="24" width="372" height="272" rx="5" />
      <g className="ui-landing-overload-content">
        {PLACEHOLDERS.map(({ radius, ...box }) => (
          <rect key={`${box.x} ${box.y}`} {...box} rx={radius} />
        ))}
      </g>
      <g className="ui-landing-overload-lit">
        <g className="ui-landing-overload-lights">
          <Lights />
        </g>
        <path className="ui-landing-overload-outline" d={outline(place)} stroke={paint("edge")} />
      </g>
    </g>
  );
}

export function LandingOverload({ label }: { label: string }): React.JSX.Element {
  const id = useId();
  const paint = (name: string): string => `url(#${id}-${name})`;

  return (
    <div className="ui-landing-scene ui-landing-overload" role="img" aria-label={label}>
      <svg viewBox={`0 0 ${SCENE.WIDTH} ${SCENE.HEIGHT}`} aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-glow-across`}>
            <stop data-ink="peach" />
            <stop data-ink="purple" offset="0.5" />
            <stop data-ink="blue" offset="1" />
          </linearGradient>
          <linearGradient id={`${id}-glow-down`} x1="0" y1="1" x2="0" y2="0">
            <stop data-ink="coral" />
            <stop data-ink="peach" offset="1" />
          </linearGradient>
          <linearGradient id={`${id}-edge`} x1="1" y1="0" x2="0" y2="1">
            <stop data-ink="blue" />
            <stop data-ink="purple" offset="0.4" />
            <stop data-ink="peach" offset="0.75" />
            <stop data-ink="red" offset="1" />
          </linearGradient>
          <filter
            id={`${id}-blur`}
            filterUnits="userSpaceOnUse"
            x="-80"
            y="-60"
            width="300"
            height="320"
          >
            <feGaussianBlur stdDeviation="12" />
          </filter>
        </defs>
        <g className="ui-landing-overload-windows">
          {OVERLOAD_WINDOWS.map((place) => (
            <BrowserWindow key={place.id} place={place} paint={paint} />
          ))}
        </g>
      </svg>
    </div>
  );
}
