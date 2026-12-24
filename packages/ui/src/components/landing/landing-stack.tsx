import { useEffect, useId, useState } from "react";
import { GLYPH, WrenchIcon } from "../../icons/icons.js";
import { RunAgentsIcon } from "../../icons/lucide-glyphs.js";
import { MARK_PROVIDER, ProviderMark } from "../../marks/provider-mark.js";
import { useMotionHeld } from "../../use-motion-held.js";
import { ROVING_STOP, rovingItem, useRovingKeys } from "../roving-keys/roving-keys.js";

const PLATE = { SIDE: 104, DEEP: 9, ROUND: 9, GLYPH: 36 } as const;

const RISE = { STEP: 26, CHOSEN: 34, ABOVE: 24 } as const;

const GLOW = { ACROSS: 70, DOWN: 24, BELOW: 18, BLUR: 14 } as const;

const CENTER = 120;

const TOP = 69;

const ISOMETRIC = "matrix(1 0.5 -1 0.5 0 0)";

const TURN_MS = 2600;

function GitHubGlyph(): React.JSX.Element {
  return <ProviderMark provider={MARK_PROVIDER.GITHUB} />;
}

type StackLayer = {
  readonly id: string;
  readonly title: string;
  readonly hint: string;
  readonly Glyph: React.ComponentType;
};

const LAYERS: readonly StackLayer[] = [
  { id: "apps", title: "Apps", hint: "Desktop, web, iOS", Glyph: GLYPH.DESKTOP },
  { id: "agents", title: "Agents", hint: "Claude, GPT, Gemini", Glyph: RunAgentsIcon },
  { id: "sandboxes", title: "Sandboxes", hint: "Cloud", Glyph: GLYPH.CLOUD },
  { id: "tools", title: "Tools", hint: "MCP", Glyph: WrenchIcon },
  { id: "github", title: "GitHub", hint: "Pull requests", Glyph: GitHubGlyph },
];

function plateTop(index: number, chosen: number): number {
  const rest = TOP + index * RISE.STEP;

  if (index < chosen) return rest - RISE.CHOSEN - RISE.ABOVE;

  return index === chosen && chosen < LAYERS.length - 1 ? rest - RISE.CHOSEN : rest;
}

function PlateRect({ className }: { className: string }): React.JSX.Element {
  return <rect className={className} width={PLATE.SIDE} height={PLATE.SIDE} rx={PLATE.ROUND} />;
}

function Plate({
  layer: { Glyph },
  index,
  chosen,
  glowId,
}: {
  layer: StackLayer;
  index: number;
  chosen: number;
  glowId: string;
}): React.JSX.Element {
  const inset = (PLATE.SIDE - PLATE.GLYPH) / 2;

  return (
    <g
      className="ui-landing-stack-plate"
      data-chosen={index === chosen || undefined}
      data-above={index < chosen || undefined}
      style={{ transform: `translate(${CENTER}px, ${plateTop(index, chosen)}px)` }}
    >
      <ellipse
        className="ui-landing-stack-glow"
        cy={PLATE.SIDE / 2 + PLATE.DEEP + GLOW.BELOW}
        rx={GLOW.ACROSS}
        ry={GLOW.DOWN}
        filter={`url(#${glowId})`}
      />
      <g transform={`translate(0 ${PLATE.DEEP}) ${ISOMETRIC}`}>
        <PlateRect className="ui-landing-stack-side" />
        <PlateRect className="ui-landing-stack-side-lit" />
      </g>
      <g transform={ISOMETRIC}>
        <PlateRect className="ui-landing-stack-face" />
        <PlateRect className="ui-landing-stack-face-lit" />
        <svg
          className="ui-landing-stack-glyph"
          aria-hidden="true"
          x={inset}
          y={inset}
          width={PLATE.GLYPH}
          height={PLATE.GLYPH}
        >
          <Glyph />
        </svg>
      </g>
    </g>
  );
}

export function StackScene(): React.JSX.Element {
  const glowId = `${useId()}glow`;
  const [chosen, setChosen] = useState(0);
  const [picked, setPicked] = useState(false);
  const [paused, setPaused] = useState(false);
  const held = useMotionHeld();
  const playing = !(held || paused || picked);

  useEffect(() => {
    if (!playing) return undefined;

    const timer = window.setInterval(() => setChosen((at) => (at + 1) % LAYERS.length), TURN_MS);

    return () => window.clearInterval(timer);
  }, [playing]);

  const rows = useRovingKeys<HTMLDivElement>({
    stop: ROVING_STOP.CHOSEN,
    moveTo: (row) => {
      row.focus();
      row.click();
    },
  });

  return (
    <section
      className="ui-landing-scene ui-landing-stack"
      aria-label="Layers of the platform"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="ui-landing-stack-frame">
        <svg className="ui-landing-stack-art" viewBox="0 0 240 320" aria-hidden="true">
          <defs>
            <filter id={glowId} x="-60%" y="-120%" width="220%" height="340%">
              <feGaussianBlur stdDeviation={GLOW.BLUR} />
            </filter>
          </defs>
          {LAYERS.map((layer, index) => (
            <Plate key={layer.id} layer={layer} index={index} chosen={chosen} glowId={glowId} />
          )).reverse()}
        </svg>
        <div
          {...rows}
          className="ui-landing-stack-menu"
          role="tablist"
          aria-label="Layers"
          aria-orientation="vertical"
        >
          <span
            className="ui-landing-stack-pill"
            aria-hidden="true"
            style={{ transform: `translateY(${chosen * 100}%)` }}
          />
          {LAYERS.map((layer, index) => (
            <button
              key={layer.id}
              {...rovingItem()}
              type="button"
              role="tab"
              aria-selected={index === chosen}
              tabIndex={index === chosen ? 0 : -1}
              className="ui-landing-stack-row"
              onClick={() => {
                setPicked(true);
                setChosen(index);
              }}
            >
              <span className="ui-landing-stack-title">{layer.title}</span>
              <span>{layer.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
