import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import { useMotionHeld } from "../../use-motion-held.js";

export const AGENT_POINTER_KIND = { MOVE: "move", CLICK: "click", TYPE: "type" } as const;

export type AgentPointerKind = (typeof AGENT_POINTER_KIND)[keyof typeof AGENT_POINTER_KIND];

export const AGENT_POINTER_GROUND = { LIGHT: "light", DARK: "dark" } as const;

export type AgentPointerGround = (typeof AGENT_POINTER_GROUND)[keyof typeof AGENT_POINTER_GROUND];

const ARROW = "M1 1 13.07 5.16Q15.2 5.89 13.56 6.58L8.64 8.64 6.58 13.56Q5.89 15.2 5.16 13.07Z";

const ARROW_REACH = 16;

function heldToBox(share: number): number {
  return Number.isFinite(share) ? Math.max(0, Math.min(1, share)) : 0;
}

function useBoxSize(): [React.RefObject<HTMLDivElement | null>, { width: number; height: number }] {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const element = box.current;

    if (element === null) return;

    const measure = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setSize((was) => (was.width === width && was.height === height ? was : { width, height }));
    };

    measure();

    if (typeof ResizeObserver === "undefined") return;
    const heard = new ResizeObserver(measure);
    heard.observe(element);

    return () => heard.disconnect();
  }, []);

  return [box, size];
}

export function AgentPointer({
  x,
  y,
  kind,
  move,
  shown,
  ground,
}: {
  x: number;
  y: number;
  kind: AgentPointerKind;
  move: string | number;
  shown: boolean;
  ground?: AgentPointerGround | undefined;
}): React.JSX.Element {
  const still = useMotionHeld();
  const [box, size] = useBoxSize();
  const across = heldToBox(x);
  const down = heldToBox(y);
  const flipX = size.width > 0 && (1 - across) * size.width < ARROW_REACH;
  const flipY = size.height > 0 && (1 - down) * size.height < ARROW_REACH;

  const style: CSSProperties = {
    "--ui-agent-pointer-x": String(across),
    "--ui-agent-pointer-y": String(down),
  };

  return (
    <div ref={box} className="ui-agent-pointer-box" aria-hidden="true">
      <div
        className="ui-agent-pointer"
        data-shown={shown ? "" : undefined}
        data-still={still ? "" : undefined}
        data-kind={kind}
        data-flip-x={flipX ? "" : undefined}
        data-flip-y={flipY ? "" : undefined}
        data-ground={ground}
        style={style}
      >
        <span className="ui-agent-pointer-halo" />
        <div className="ui-agent-pointer-sway">
          <svg key={move} className="ui-agent-pointer-arrow" viewBox="1 1 16 16" aria-hidden="true">
            <path d={ARROW} />
          </svg>
        </div>
        {kind === AGENT_POINTER_KIND.CLICK && shown && !still ? (
          <span key={move} className="ui-agent-pointer-ripple" />
        ) : null}
      </div>
    </div>
  );
}
