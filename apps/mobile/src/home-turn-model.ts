interface Size {
  readonly width: number;
  readonly height: number;
}

interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface ViewFrame extends Size {
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

export interface HomeTurnLook {
  readonly frame: Size;
  readonly windowDrawn: Size;
  readonly windowNow: Size;
  readonly laidOut: Size;
  readonly insets: Insets;
  readonly views: readonly ViewFrame[];
}

export interface HomeTurn {
  readonly first: HomeTurnLook;
  readonly later: HomeTurnLook | undefined;
  readonly turnedAway: boolean;
}

export const HOME_TURN_END = { STUCK: "stuck", LATE: "late", UNSEEN: "unseen" } as const;

const LEAST_SHARE_OF_FRAME = 0.6;

type HomeTurnEnd = (typeof HOME_TURN_END)[keyof typeof HOME_TURN_END];

export function isLandscape({ width, height }: Size): boolean {
  return width > height;
}

function farApart(a: number, b: number): boolean {
  return Math.min(a, b) < LEAST_SHARE_OF_FRAME * Math.max(a, b);
}

export function turnLeftBehind({
  frame,
  laidOut,
  windowDrawn,
  windowNow,
  views,
}: HomeTurnLook): boolean {
  return [laidOut, windowDrawn, windowNow, ...views].some(
    (size) =>
      isLandscape(size) !== isLandscape(frame) ||
      farApart(size.width, frame.width) ||
      farApart(size.height, frame.height),
  );
}

export function homeTurnEnd({ later }: HomeTurn): HomeTurnEnd {
  if (later === undefined) return HOME_TURN_END.UNSEEN;

  return turnLeftBehind(later) ? HOME_TURN_END.STUCK : HOME_TURN_END.LATE;
}
