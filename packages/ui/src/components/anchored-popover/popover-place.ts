export const POPOVER_SIDE = {
  ABOVE: "above",
  BELOW: "below",
} as const;

export type PopoverSide = (typeof POPOVER_SIDE)[keyof typeof POPOVER_SIDE];

export const POPOVER_ALIGN = {
  START: "start",
  END: "end",
} as const;

export type PopoverAlign = (typeof POPOVER_ALIGN)[keyof typeof POPOVER_ALIGN];

export const POPOVER_WIDTH = {
  NARROW: "narrow",
  REGULAR: "regular",
  WIDE: "wide",
  FIT: "fit",
} as const;

export type PopoverWidth = (typeof POPOVER_WIDTH)[keyof typeof POPOVER_WIDTH];

const POPOVER_GAP = 4;

const POPOVER_MARGIN = 8;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PopoverPlace {
  side: PopoverSide;
  align: PopoverAlign;
  inset: number;
  width: number;
  most: number;
  room: number;
  shift: number;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}

export function popoverPlace(input: {
  anchor: Box;
  room: Box;
  width: number;
  height: number;
  align: PopoverAlign;
  side?: PopoverSide | undefined;
  least?: number | undefined;
}): PopoverPlace {
  const { anchor, room, align } = input;
  const most = room.right - room.left - 2 * POPOVER_MARGIN;
  const width = Math.min(input.width, most);
  const low = room.left + POPOVER_MARGIN;
  const high = room.right - POPOVER_MARGIN - width;
  const startLeft = anchor.left;
  const endLeft = anchor.right - width;

  const [asked, other, swapped] =
    align === POPOVER_ALIGN.START
      ? [startLeft, endLeft, POPOVER_ALIGN.END]
      : [endLeft, startLeft, POPOVER_ALIGN.START];

  const fits = (left: number) => left >= low && left <= high;
  const left = fits(asked) ? asked : fits(other) ? other : clamp(asked, low, high);
  const above = anchor.top - room.top - POPOVER_GAP - POPOVER_MARGIN;
  const below = room.bottom - anchor.bottom - POPOVER_GAP - POPOVER_MARGIN;
  const wanted = input.side ?? POPOVER_SIDE.ABOVE;

  const [own, across, turned] =
    wanted === POPOVER_SIDE.ABOVE
      ? [above, below, POPOVER_SIDE.BELOW]
      : [below, above, POPOVER_SIDE.ABOVE];

  const turns = own < input.height && (across >= input.height || across > own);
  const side = turns ? turned : wanted;
  const inset = align === POPOVER_ALIGN.START ? left - anchor.left : anchor.right - left - width;
  const open = side === POPOVER_SIDE.BELOW ? below : above;
  const whole = room.bottom - room.top - POPOVER_GAP - 2 * POPOVER_MARGIN;
  const least = Math.min(input.least ?? 0, whole);
  const shift = open < least && input.height >= open ? least - open : 0;

  return {
    side,
    align: !fits(asked) && fits(other) ? swapped : align,
    inset,
    width,
    most,
    room: Math.max(open + shift, 0),
    shift,
  };
}

export function samePlace(a: PopoverPlace | undefined, b: PopoverPlace): boolean {
  return (
    a !== undefined &&
    a.side === b.side &&
    a.align === b.align &&
    a.inset === b.inset &&
    a.width === b.width &&
    a.most === b.most &&
    a.room === b.room &&
    a.shift === b.shift
  );
}
