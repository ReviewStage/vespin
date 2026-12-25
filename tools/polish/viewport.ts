export interface Frame {
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
  readonly phone: boolean;
}

export const WIDE_FRAME: Frame = { width: 1280, height: 840, zoom: 1, phone: false };
export const PHONE_FRAME: Frame = { width: 390, height: 844, zoom: 1, phone: true };
