import { createContext, type ReactNode, useContext } from "react";
import { LOOP_FRAMES, useLoopFramesLoaded } from "../motion/loop-frames.js";

const VIEW_BOX = "0 0 16 16";

const REST_INK = 0.18;

const RAY_COUNT = 8;

const RAYS = Array.from({ length: RAY_COUNT }, (_, ray) => ({
  turn: `rotate(${(ray * 360) / RAY_COUNT} 8 8)`,
  ink: 1 - (1 - REST_INK) * (((RAY_COUNT - ray) % RAY_COUNT) / RAY_COUNT),
}));

function Rays(): React.JSX.Element {
  const framesLoaded = useLoopFramesLoaded(LOOP_FRAMES.WORKING_TURN);

  return (
    <span
      className="ui-working-mark-rays absolute inset-0"
      data-frames-loaded={framesLoaded || undefined}
    >
      <svg className="block size-full" viewBox={VIEW_BOX} aria-hidden="true">
        {RAYS.map(({ turn, ink }) => (
          <line
            key={turn}
            x1="8"
            y1="1.75"
            x2="8"
            y2="4.75"
            transform={turn}
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity={ink}
          />
        ))}
      </svg>
    </span>
  );
}

export function WorkingMark(): React.JSX.Element {
  return (
    <span
      className="ui-working-mark relative inline-block size-working-mark flex-none align-middle"
      aria-hidden="true"
    >
      <Rays />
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
