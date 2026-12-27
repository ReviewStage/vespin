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

export interface HomeTurn {
  readonly frame: Size;
  readonly window: Size;
  readonly laidOut: Size;
  readonly insets: Insets;
  readonly turnedCovered: boolean;
}

export function isLandscape({ width, height }: Size): boolean {
  return width > height;
}

export function turnLeftBehind({ frame, window, laidOut }: HomeTurn): boolean {
  const landscape = isLandscape(frame);

  return isLandscape(laidOut) !== landscape || isLandscape(window) !== landscape;
}
