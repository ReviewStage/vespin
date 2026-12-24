import { createContext, type ReactNode, useContext } from "react";
import { LOOP_FRAMES, useLoopFramesLoaded } from "../motion/loop-frames.js";

const CELL = 3;

const PITCH = 5;

const SIDE = 16;

const INSET = (SIDE - (2 * PITCH + CELL)) / 2;

const REST_INK = 0.3;

const BREATH_FRAMES = 16;

const BREATH_LAG = 2;

const GRID = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => [column, row] as const));

function cellStyle(column: number, row: number): React.CSSProperties {
  const percent = (pixels: number) => `${(pixels / SIDE) * 100}%`;

  return {
    left: percent(INSET + column * PITCH),
    top: percent(INSET + row * PITCH),
    width: percent(CELL),
    height: percent(CELL),
  };
}

function cellInk(column: number, row: number): number {
  const phase = ((((-(column + row) * BREATH_LAG) / BREATH_FRAMES) % 1) + 1) % 1;

  return REST_INK + (1 - REST_INK) * (1 - Math.abs(1 - 2 * phase));
}

export function WorkingMark(): React.JSX.Element {
  const framesLoaded = useLoopFramesLoaded(LOOP_FRAMES.WORKING_BREATH);

  return (
    <span
      className="ui-working-mark relative inline-block size-working-mark flex-none align-middle"
      data-frames-loaded={framesLoaded || undefined}
      aria-hidden="true"
    >
      {GRID.map(([column, row], index) => (
        <span
          key={index}
          className="ui-working-mark-cell absolute rounded-working-mark-cell bg-current"
          style={{ ...cellStyle(column, row), opacity: cellInk(column, row) }}
        />
      ))}
    </span>
  );
}

const FacesShowWorkContext = createContext(true);

export function FacesAtRest({ children }: { children: ReactNode }): React.JSX.Element {
  return <FacesShowWorkContext.Provider value={false}>{children}</FacesShowWorkContext.Provider>;
}

export function useFacesShowWork(): boolean {
  return useContext(FacesShowWorkContext);
}
