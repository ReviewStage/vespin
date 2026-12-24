import { useId, useState } from "react";

export type TabOverloadProps = {
  className?: string;
  label?: string;
};

const windows = [
  { n: 1, x: 30, y: 68 },
  { n: 2, x: 125, y: 56 },
  { n: 3, x: 220, y: 44 },
] as const;

export function TabOverload({
  className,
  label = "Three overlapping browser windows full of placeholder content",
}: TabOverloadProps): React.JSX.Element {
  const id = `ui-to${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const [hovered, setHovered] = useState<number>();

  return (
    <div className={["ui-to", className].filter(Boolean).join(" ")} role="img" aria-label={label}>
      <svg className="ui-to-art" data-hovered={hovered} viewBox="0 0 360 240" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-blob-h`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--ui-color-tab-overload-peach)" stopOpacity="0.3" />
            <stop offset="50%" stopColor="var(--ui-color-tab-overload-purple)" stopOpacity="0.3" />
            <stop offset="100%" stopColor="var(--ui-color-tab-overload-blue)" stopOpacity="0.3" />
          </linearGradient>
          <linearGradient id={`${id}-blob-v`} x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="var(--ui-color-tab-overload-coral)" stopOpacity="0.3" />
            <stop offset="100%" stopColor="var(--ui-color-tab-overload-peach)" stopOpacity="0.3" />
          </linearGradient>
          <filter id={`${id}-blur`} x="-200%" y="-200%" width="500%" height="500%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
          <linearGradient id={`${id}-stroke`} x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="var(--ui-color-tab-overload-edge-blue)" />
            <stop offset="40%" stopColor="var(--ui-color-tab-overload-edge-purple)" />
            <stop offset="75%" stopColor="var(--ui-color-tab-overload-edge-peach)" />
            <stop offset="100%" stopColor="var(--ui-color-tab-overload-edge-pink)" />
          </linearGradient>
        </defs>

        {windows.map(({ n, x, y }) => (
          <g key={n}>
            <g className={`ui-to-blobs ui-to-blobs-${n}`}>
              <ellipse
                cx={x + 70}
                cy={y + 8}
                rx="90"
                ry="14"
                fill={`url(#${id}-blob-h)`}
                filter={`url(#${id}-blur)`}
              />
              <ellipse
                cx={x + 8}
                cy={y + 96}
                rx="14"
                ry="90"
                fill={`url(#${id}-blob-v)`}
                filter={`url(#${id}-blur)`}
              />
            </g>
            <g
              className={`ui-to-tab ui-to-tab-${n}`}
              transform={`translate(${x} ${y})`}
              onPointerEnter={() => setHovered(n)}
              onPointerLeave={() => setHovered(undefined)}
            >
              <rect
                className="ui-to-frame"
                width="380"
                height="300"
                rx="6"
                fill="var(--ui-color-tab-overload-frame)"
                stroke="var(--ui-color-tab-overload-frame-line)"
                strokeWidth="0.7"
              />
              <circle
                className="ui-to-dot"
                cx="14"
                cy="14"
                r="3"
                fill="var(--ui-color-tab-overload-dot)"
              />
              <circle
                className="ui-to-dot"
                cx="24"
                cy="14"
                r="3"
                fill="var(--ui-color-tab-overload-dot)"
              />
              <circle
                className="ui-to-dot"
                cx="34"
                cy="14"
                r="3"
                fill="var(--ui-color-tab-overload-dot)"
              />
              <rect
                className="ui-to-page"
                x="4"
                y="24"
                width="372"
                height="272"
                rx="5"
                fill="var(--ui-color-tab-overload-page)"
                stroke="var(--ui-color-tab-overload-page-line)"
                strokeWidth="0.7"
              />
            </g>
            <g className={`ui-to-content ui-to-content-${n}`} transform={`translate(${x} ${y})`}>
              <rect
                className="ui-to-bar"
                x="12"
                y="36"
                width="30"
                height="30"
                rx="4"
                fill="var(--ui-color-tab-overload-bar)"
              />
              <rect
                className="ui-to-bar"
                x="52"
                y="38"
                width="100"
                height="6"
                rx="2"
                fill="var(--ui-color-tab-overload-bar)"
              />
              <rect
                className="ui-to-bar"
                x="52"
                y="46"
                width="100"
                height="6"
                rx="2"
                fill="var(--ui-color-tab-overload-bar)"
              />
              <rect
                className="ui-to-bar"
                x="52"
                y="54"
                width="35"
                height="6"
                rx="2"
                fill="var(--ui-color-tab-overload-bar)"
              />
              <rect
                className="ui-to-bar"
                x="12"
                y="72"
                width="140"
                height="6"
                rx="2"
                fill="var(--ui-color-tab-overload-bar)"
              />
              <rect
                className="ui-to-bar"
                x="12"
                y="80"
                width="140"
                height="6"
                rx="2"
                fill="var(--ui-color-tab-overload-bar)"
              />
              <rect
                className="ui-to-bar"
                x="12"
                y="88"
                width="55"
                height="6"
                rx="2"
                fill="var(--ui-color-tab-overload-bar)"
              />
            </g>
          </g>
        ))}

        {windows.map(({ n, x, y }) => (
          <g key={n} className={`ui-to-front ui-to-front-${n}`}>
            <circle cx={x + 14} cy={y + 14} r="3" fill="var(--ui-color-tab-overload-coral)" />
            <circle cx={x + 24} cy={y + 14} r="3" fill="var(--ui-color-tab-overload-peach)" />
            <circle cx={x + 34} cy={y + 14} r="3" fill="var(--ui-color-tab-overload-blue)" />
            <path
              d={`M ${x} 240 L ${x} ${y + 6} A 6 6 0 0 1 ${x + 6} ${y} L ${n === 3 ? 360 : x + 95} ${y}`}
              fill="none"
              stroke={`url(#${id}-stroke)`}
              strokeWidth="0.8"
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
