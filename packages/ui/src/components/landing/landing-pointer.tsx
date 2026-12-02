import { type RefObject, useLayoutEffect, useState } from "react";
import { cssCustomProperties } from "../../css.js";

type Point = { readonly x: number; readonly y: number; readonly jump: boolean };

const REST = { X: 0.82, Y: 0.84 } as const;

const REACH_PX = 120;

export function usePointer(
  scene: RefObject<HTMLElement | null>,
  target: string | null,
  beat: number,
): Point | null {
  const [point, setPoint] = useState<Point | null>(null);

  useLayoutEffect(() => {
    const root = scene.current;

    if (!root) return undefined;

    let size = { width: 0, height: 0 };

    const measure = (jump: boolean): void => {
      const box = root.getBoundingClientRect();

      size = { width: box.width, height: box.height };

      if (target === null) {
        setPoint({ x: box.width * REST.X, y: box.height * REST.Y, jump });

        return;
      }

      const found = root.querySelector(target);

      if (found === null) return;
      const rect = found.getBoundingClientRect();

      setPoint({
        x: rect.left - box.left + Math.min(rect.width / 2, REACH_PX),
        y: rect.top - box.top + rect.height / 2,
        jump,
      });
    };

    measure(false);

    const watch = new ResizeObserver(() => {
      const box = root.getBoundingClientRect();

      if (box.width !== size.width || box.height !== size.height) measure(true);
    });

    watch.observe(root);

    return () => watch.disconnect();
  }, [scene, target, beat]);

  return point;
}

export function DemoPointer({
  point,
  pressed,
}: {
  point: Point | null;
  pressed: boolean;
}): React.JSX.Element | null {
  if (point === null) return null;

  return (
    <span
      className="ui-landing-pointer"
      aria-hidden="true"
      data-jump={point.jump || undefined}
      style={cssCustomProperties({
        "--ui-landing-pointer-x": `${point.x}px`,
        "--ui-landing-pointer-y": `${point.y}px`,
      })}
    >
      <span className="ui-landing-pointer-down">
        <svg
          className="ui-landing-pointer-arrow"
          viewBox="0 0 16 20"
          aria-hidden="true"
          focusable="false"
          data-pressed={pressed || undefined}
        >
          <path d="M1 1v15.5l4.2-4.1 2.9 6.6 2.6-1.1-2.9-6.5H14L1 1z" />
        </svg>
      </span>
    </span>
  );
}
