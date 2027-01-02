export const REPEAT_WITHIN_MS = 1000;

export const REPEAT_RADIUS_PT = 30;

const REPEAT_TAPS = 3;

export interface TapPoint {
  readonly x: number;
  readonly y: number;
}

export interface RepeatedTaps {
  readonly at: number;
  readonly taps: number;
}

interface Spot {
  readonly at: number;
  readonly point: TapPoint;
  lastAt: number;
  taps: number;
}

let answeredAt = Number.NEGATIVE_INFINITY;

export function noteTapAnswered(): void {
  answeredAt = performance.now();
}

export function repeatTaps(
  repeated: (repeat: RepeatedTaps) => void,
): (at: number, point: TapPoint) => void {
  let spot: Spot | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const settle = () => {
    clearTimeout(settling);
    const ended = spot;
    spot = undefined;

    if (ended === undefined || ended.taps < REPEAT_TAPS || answeredAt >= ended.at) return;
    repeated({ at: ended.at, taps: ended.taps });
  };

  return (at, point) => {
    const near =
      spot !== undefined &&
      at - spot.lastAt <= REPEAT_WITHIN_MS &&
      Math.hypot(point.x - spot.point.x, point.y - spot.point.y) <= REPEAT_RADIUS_PT;

    if (spot === undefined || !near || answeredAt >= spot.at) {
      settle();
      spot = { at, point, lastAt: at, taps: 1 };
    } else {
      spot.lastAt = at;
      spot.taps += 1;
    }

    clearTimeout(settling);
    settling = setTimeout(settle, REPEAT_WITHIN_MS);
  };
}
