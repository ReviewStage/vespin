export const MEDIA_BOUNDS = { WIDTH: 280, HEIGHT: 360 } as const;

const FAILED_WIDTH = 240;

export interface MediaBounds {
  readonly WIDTH: number;
  readonly HEIGHT: number;
}

export const COLUMN_BOUNDS: MediaBounds = {
  WIDTH: Number.POSITIVE_INFINITY,
  HEIGHT: Number.POSITIVE_INFINITY,
};

const UNSIZED_ASPECT = 16 / 9;

export interface MediaSize {
  readonly width: number;
  readonly height: number;
}

export interface MediaFrame {
  readonly width: number;
  readonly aspectRatio: number;
}

export function mediaFrame(
  natural: MediaSize | null | undefined,
  bounds: MediaBounds = MEDIA_BOUNDS,
): MediaFrame {
  if (natural == null || natural.width <= 0 || natural.height <= 0) {
    return { width: Math.min(bounds.WIDTH, MEDIA_BOUNDS.WIDTH), aspectRatio: UNSIZED_ASPECT };
  }

  const aspectRatio = natural.width / natural.height;
  const width = Math.min(natural.width, bounds.WIDTH, bounds.HEIGHT * aspectRatio);

  return { width, aspectRatio };
}

export function failedFrame(frame: MediaFrame): MediaFrame {
  return { ...frame, width: Math.max(frame.width, FAILED_WIDTH) };
}
