import { type RefObject, useLayoutEffect, useRef } from "react";

export function useRoomTaken<Floated extends HTMLElement>(
  onRoom: (room: number) => void,
): RefObject<Floated | null> {
  const float = useRef<Floated>(null);
  const said = useRef(onRoom);
  said.current = onRoom;

  useLayoutEffect(() => {
    const element = float.current;

    if (element === null) return;

    const measure = () => {
      const margin = Number.parseFloat(getComputedStyle(element).marginBlockEnd);
      said.current(element.getBoundingClientRect().height + (Number.isFinite(margin) ? margin : 0));
    };

    measure();
    const heard = new ResizeObserver(measure);
    heard.observe(element);

    return () => {
      heard.disconnect();
      said.current(0);
    };
  }, []);

  return float;
}
