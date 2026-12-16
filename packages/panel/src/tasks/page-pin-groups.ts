import type { FrameBox } from "@repo/features/page-pick";
import { pinPlace } from "./comment-focus.js";

const PAGE_PIN_SIZE = { HEIGHT: 28, WIDEST: 40 } as const;

interface PagePinAt<T> {
  readonly path: string;
  readonly box: FrameBox;
  readonly threads: readonly T[];
}

function drawnAt(box: FrameBox) {
  const { left, top } = pinPlace(box, 0);

  return { left: Math.max(left - PAGE_PIN_SIZE.WIDEST, 0), top };
}

export function pagePinGroups<T>(pins: readonly PagePinAt<T>[]) {
  const ordered = [...pins].sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left);
  const groups: { path: string; paths: string[]; box: FrameBox; threads: T[] }[] = [];

  for (const pin of ordered) {
    const spot = drawnAt(pin.box);

    const group = groups.find((each) => {
      const other = drawnAt(each.box);

      return (
        Math.abs(spot.top - other.top) < PAGE_PIN_SIZE.HEIGHT &&
        Math.abs(spot.left - other.left) < PAGE_PIN_SIZE.WIDEST
      );
    });

    if (group === undefined) {
      groups.push({ path: pin.path, paths: [pin.path], box: pin.box, threads: [...pin.threads] });
    } else {
      group.paths.push(pin.path);
      group.threads.push(...pin.threads);
    }
  }

  return groups;
}
