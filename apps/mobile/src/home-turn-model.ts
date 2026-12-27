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

type HomeTurnEnd = (typeof HOME_TURN_END)[keyof typeof HOME_TURN_END];

export function isLandscape({ width, height }: Size): boolean {
  return width > height;
}

export function turnLeftBehind(look: HomeTurnLook): boolean {
  const landscape = isLandscape(look.frame);

  return [look.laidOut, look.windowDrawn, look.windowNow, ...look.views].some(
    (size) => isLandscape(size) !== landscape,
  );
}

export function homeTurnEnd({ later }: HomeTurn): HomeTurnEnd {
  if (later === undefined) return HOME_TURN_END.UNSEEN;

  return turnLeftBehind(later) ? HOME_TURN_END.STUCK : HOME_TURN_END.LATE;
}
