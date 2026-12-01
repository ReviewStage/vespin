/**
 * working-mark.tsx -- the one mark an agent at work wears: two pixels standing mid-chase round the edge of a small grid, in the gray ink around it.
 *
 * Every place that says an agent is working draws this mark. It stands inside
 * the 16px icon seat: eight 3px cells lapped round a 3×3 grid, 2px apart,
 * two pixels and the fainter tail behind each lit on them, mid-lap, so the
 * mark always lights four cells and reads as working. Note that it stands
 * still wherever it repeats: a lap played on every mark a list or a feed
 * drew cost the renderer and the GPU by the mark (#11151, #11757). One mark
 * a window may play the lap instead, each pixel stepping a cell two and a
 * half times a second (`working-mark.css`): a mark asks for it (`WORKING_MARK_MOTION.LAP`),
 * the window's newest asker holds it, and every other mark stands still, so
 * however many places ask, no more than one mark moves. The mark itself
 * is decorative; the seat it stands in names it. Its side is 16px unless a
 * container sets `--ui-working-mark-size`.
 *
 * It is drawn in the Tailwind theme's utilities: every cell is placed and
 * sized in percentages of the mark's side, so the grid scales with the side
 * and a glyph's seat around it never stretches it.
 */

import { useEffect, useState, useSyncExternalStore } from "react";

/** How a working mark may move: still, as every mark stands, or asking for the window's one lap. */
export const WORKING_MARK_MOTION = {
  STILL: "still",
  LAP: "lap",
} as const;

export type WorkingMarkMotion = (typeof WORKING_MARK_MOTION)[keyof typeof WORKING_MARK_MOTION];

/**
 * The pixels the mark lights: each chaser and the fainter tail one cell
 * behind it, with the track cell it stands on.
 */
const WORKING_DOTS = [
  { dot: "lead", restsOn: 1, tail: false },
  { dot: "lead-tail", restsOn: 0, tail: true },
  { dot: "trail", restsOn: 5, tail: false },
  { dot: "trail-tail", restsOn: 4, tail: true },
] as const;

/** One cell's side, in CSS pixels. */
const CELL = 3;

/** One step from a cell to the next, cell and gap, in CSS pixels. */
const PITCH = 5;

/** The mark's side, in CSS pixels: the 16px icon seat. */
const SIDE = 16;

/** Where the first cell starts, from the mark's corner: the grid centered in the side. */
const INSET = (SIDE - (2 * PITCH + CELL)) / 2;

/** The cells of the track, in the order the chasers lap them. */
const TRACK = [
  [0, 0],
  [1, 0],
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [0, 1],
] as const;

/** A cell's box in the mark, in percentages of its side, so the grid scales with the side. */
function cellStyle(column: number, row: number): React.CSSProperties {
  const percent = (pixels: number) => `${(pixels / SIDE) * 100}%`;

  return {
    left: percent(INSET + column * PITCH),
    top: percent(INSET + row * PITCH),
    width: percent(CELL),
    height: percent(CELL),
  };
}

/** The `transform` that sets a pixel on the track cell at `index`, from the first cell it is drawn on. */
function cellTransform(index: number): string {
  const [column, row] = TRACK[index % TRACK.length] ?? TRACK[0];
  // Note that a percentage in `translate` is of the pixel's own side, so one step is a pitch in cells.
  const step = (cells: number) => `${Number(((cells * PITCH * 100) / CELL).toFixed(3))}%`;

  return `translate(${step(column)}, ${step(row)})`;
}

/** The lit pixels, each on its cell of the lap. */
function WorkingDots(): React.JSX.Element {
  return (
    <>
      {WORKING_DOTS.map(({ dot, restsOn, tail }) => (
        <span
          key={dot}
          className={`ui-working-mark-dot absolute rounded-avatar-tile bg-current${tail ? " opacity-60" : ""}`}
          data-dot={dot}
          style={{ ...cellStyle(0, 0), transform: cellTransform(restsOn) }}
        />
      ))}
    </>
  );
}

/** The marks asking for the window's lap, in the order they asked; the newest holds it. */
const lapAskers: object[] = [];

/** What hears the lap change hands. */
const lapHeard = new Set<() => void>();

function hearLap(heard: () => void): () => void {
  lapHeard.add(heard);

  return () => lapHeard.delete(heard);
}

function tellLap(): void {
  for (const heard of lapHeard) heard();
}

/**
 * Whether this mark holds the window's one lap: while `asking`, it stands
 * among the askers, and it holds the lap while it is the newest of them, so
 * the place shown last takes it and gives it back as it goes.
 */
function useWindowLap(asking: boolean): boolean {
  const [asker] = useState(() => ({}));

  useEffect(() => {
    if (!asking) return undefined;
    lapAskers.push(asker);
    tellLap();

    return () => {
      lapAskers.splice(lapAskers.indexOf(asker), 1);
      tellLap();
    };
  }, [asking, asker]);

  return useSyncExternalStore(
    hearLap,
    () => asking && lapAskers.at(-1) === asker,
    () => false,
  );
}

/** The mark, hidden from a reader, since the seat it stands in says it. */
export function WorkingMark({
  motion = WORKING_MARK_MOTION.STILL,
}: {
  /** Whether it asks for the window's one lap; still, as every repeated mark stands, unless named. */
  motion?: WorkingMarkMotion | undefined;
}): React.JSX.Element {
  const lapping = useWindowLap(motion === WORKING_MARK_MOTION.LAP);

  return (
    <span
      className="ui-working-mark relative inline-block size-working-mark flex-none align-middle"
      data-lap={lapping ? "" : undefined}
      aria-hidden="true"
    >
      {TRACK.map(([column, row], index) => (
        <span
          key={index}
          className="ui-working-mark-track absolute rounded-avatar-tile bg-current opacity-30"
          style={cellStyle(column, row)}
        />
      ))}
      <WorkingDots />
    </span>
  );
}
