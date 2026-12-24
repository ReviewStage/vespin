import { bayerAt } from "@repo/brand";
import { type RefObject, useEffect, useRef } from "react";
import { fitCanvas, paintLoop } from "./landing-paint.js";

export const LANDING_SOLID = {
  SPHERE: "sphere",
  CYLINDER: "cylinder",
  RING: "ring",
  CUBE: "cube",
  GEM: "gem",
} as const;

export type LandingSolidForm = (typeof LANDING_SOLID)[keyof typeof LANDING_SOLID];

type Vector = readonly [number, number, number];

type Distance = (x: number, y: number, z: number) => number;

const CELL = 2;

const DOT = 1.5;

const FRAMES_PER_SECOND = 12;

const FRAMES_PER_TURN = 36;

const FIRST_ANGLE = -0.7;

const VIEW = { YAW: 0.6, PITCH: 0.5 } as const;

const MARCH = { FROM: 2, STEPS: 48, HIT: 0.004, NUDGE: 0.01 } as const;

const LIGHT = { AMBIENT: 0.14, KEY: 0.86, RIM: 0.22 } as const;

const DISTANCES: Readonly<Record<LandingSolidForm, Distance>> = {
  [LANDING_SOLID.SPHERE]: (x, y, z) => Math.hypot(x, y, z) - 0.96,
  [LANDING_SOLID.CYLINDER]: (x, y, z) => Math.max(Math.hypot(x, z) - 0.62, Math.abs(y) - 0.66),
  [LANDING_SOLID.RING]: (x, y, z) => Math.hypot(Math.hypot(x, z) - 0.64, y) - 0.27,
  [LANDING_SOLID.CUBE]: (x, y, z) => Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) - 0.56,
  [LANDING_SOLID.GEM]: (x, y, z) => (Math.abs(x) + Math.abs(y) + Math.abs(z) - 0.98) / Math.sqrt(3),
};

function fromView(x: number, y: number, z: number): Vector {
  const height = y * Math.cos(VIEW.PITCH) + z * Math.sin(VIEW.PITCH);
  const depth = z * Math.cos(VIEW.PITCH) - y * Math.sin(VIEW.PITCH);

  return [
    x * Math.cos(VIEW.YAW) - depth * Math.sin(VIEW.YAW),
    height,
    x * Math.sin(VIEW.YAW) + depth * Math.cos(VIEW.YAW),
  ];
}

function normalAt(form: LandingSolidForm, x: number, y: number): Vector | null {
  const distance = (z: number, dx = 0, dy = 0) => DISTANCES[form](...fromView(x + dx, y + dy, z));
  let z: number = MARCH.FROM;

  for (let step = 0; step < MARCH.STEPS && z > -MARCH.FROM; step += 1) {
    const left = distance(z);

    if (left < MARCH.HIT) {
      const dx = distance(z, MARCH.NUDGE) - distance(z, -MARCH.NUDGE);
      const dy = distance(z, 0, MARCH.NUDGE) - distance(z, 0, -MARCH.NUDGE);
      const dz = distance(z + MARCH.NUDGE) - distance(z - MARCH.NUDGE);
      const length = Math.hypot(dx, dy, dz) || 1;

      return [dx / length, dy / length, dz / length];
    }

    z -= left;
  }

  return null;
}

function normalsOf(form: LandingSolidForm, side: number): readonly (Vector | null)[] {
  return Array.from({ length: side * side }, (_, place) =>
    normalAt(
      form,
      (((place % side) + 0.5) / side) * 2 - 1,
      1 - ((Math.floor(place / side) + 0.5) / side) * 2,
    ),
  );
}

function shadeOf([x, y, z]: Vector, angle: number): number {
  const key = Math.max(0, x * Math.sin(angle) * 0.75 + y * 0.55 + z * Math.cos(angle) * 0.45);

  return LIGHT.AMBIENT + LIGHT.KEY * key + LIGHT.RIM * (1 - z) ** 3;
}

function drawSolid(
  canvas: HTMLCanvasElement,
  normals: readonly (Vector | null)[],
  side: number,
  angle: number,
): void {
  const ratio = fitCanvas(canvas);
  const context = canvas.getContext("2d");

  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  context.fillStyle = getComputedStyle(canvas).color;

  normals.forEach((normal, place) => {
    const column = place % side;
    const row = Math.floor(place / side);

    if (normal !== null && shadeOf(normal, angle) > bayerAt(column, row))
      context.fillRect(column * CELL, row * CELL, DOT, DOT);
  });
}

function useSolid(form: LandingSolidForm, turning: boolean): RefObject<HTMLCanvasElement | null> {
  const ref = useRef<HTMLCanvasElement>(null);
  const turningRef = useRef(turning);
  useEffect(() => {
    turningRef.current = turning;
  }, [turning]);
  useEffect(() => {
    const canvas = ref.current;

    if (!canvas) return undefined;
    let side = 0;
    let normals: readonly (Vector | null)[] = [];
    let turned = 0;
    let frame = -1;

    return paintLoop(canvas, (seconds) => {
      const next = Math.floor(seconds * FRAMES_PER_SECOND);

      if (next === frame) return;
      frame = next;
      const fits = Math.floor(canvas.clientWidth / CELL);

      const moves = turningRef.current || turned % FRAMES_PER_TURN !== 0;

      if (fits === side && !moves) return;

      if (fits !== side) {
        side = fits;
        normals = normalsOf(form, side);
      }

      if (moves) turned += 1;
      drawSolid(canvas, normals, side, FIRST_ANGLE + (turned / FRAMES_PER_TURN) * 2 * Math.PI);
    });
  }, [form]);

  return ref;
}

export function LandingSolid({
  form,
  turning,
}: {
  form: LandingSolidForm;
  turning: boolean;
}): React.JSX.Element {
  return <canvas ref={useSolid(form, turning)} className="ui-landing-solid" />;
}
