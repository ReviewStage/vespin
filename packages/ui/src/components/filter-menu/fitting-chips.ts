import { type RefObject, useLayoutEffect, useState } from "react";

export function useFittingChips(
  row: RefObject<HTMLElement | null>,
  copy: RefObject<HTMLElement | null>,
  chips: string,
): number {
  const [fitting, setFitting] = useState(Number.POSITIVE_INFINITY);

  useLayoutEffect(() => {
    const line = row.current;
    const measured = copy.current;

    if (line === null || measured === null || chips === "") return;

    const place = () => {
      const ends = [...measured.children].map(
        (chip) => chip.getBoundingClientRect().right - measured.getBoundingClientRect().left,
      );

      const more = (ends.at(-1) ?? 0) - (ends.at(-2) ?? 0);
      const chipEnds = ends.slice(0, -1);
      const room = line.getBoundingClientRect().width;

      const over = chipEnds.findIndex(
        (end, at) => end + (at === chipEnds.length - 1 ? 0 : more) > room,
      );

      setFitting(over === -1 ? chipEnds.length : over);
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(line);
    observer.observe(measured);

    return () => observer.disconnect();
  }, [row, copy, chips]);

  return fitting;
}
