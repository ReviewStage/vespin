export interface Frame {
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
  readonly phone: boolean;
}

export const WIDE_FRAME: Frame = { width: 1280, height: 840, zoom: 1, phone: false };
export const LEAST_FRAME: Frame = { width: 760, height: 520, zoom: 1, phone: false };
export const PHONE_FRAME: Frame = { width: 390, height: 844, zoom: 1, phone: true };
export const ZOOMED_FRAME: Frame = { ...LEAST_FRAME, zoom: 1.25 };

export function sizedScript(frame: Frame): string {
  const width = frame.width / frame.zoom;
  const height = frame.height / frame.zoom;

  return `Math.abs(innerWidth - ${width}) < 1 && Math.abs(innerHeight - ${height}) < 1`;
}
