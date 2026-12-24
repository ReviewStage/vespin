export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Corridor {
  readonly holds: (point: Point) => boolean;
}

interface Reach {
  readonly least: number;
  readonly most: number;
}

const SLACK = 4;

function reachAlong(from: number, step: number, near: number, far: number): Reach {
  if (step === 0) {
    const level = from >= near && from <= far;

    return level ? { least: 1, most: Infinity } : { least: Infinity, most: 1 };
  }

  const one = (near - from) / step;
  const other = (far - from) / step;

  return { least: Math.min(one, other), most: Math.max(one, other) };
}

export function corridorTo(from: Point, card: DOMRect): Corridor {
  return {
    holds: (point) => {
      const x = point.x - from.x;
      const y = point.y - from.y;

      if (Math.hypot(x, y) <= SLACK) return true;
      const across = reachAlong(from.x, x, card.left - SLACK, card.right + SLACK);
      const down = reachAlong(from.y, y, card.top - SLACK, card.bottom + SLACK);

      return Math.max(1, across.least, down.least) <= Math.min(across.most, down.most);
    },
  };
}
