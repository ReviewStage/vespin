const GUIDE_GAP = 12;

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface GuidePoint {
  readonly x: number;
  readonly y: number;
}

export function guidePosition(
  settings: Rect,
  size: { readonly width: number; readonly height: number },
  workArea: Rect,
): GuidePoint {
  const right = settings.x + settings.width + GUIDE_GAP;
  const fitsRight = right + size.width <= workArea.x + workArea.width;
  const x = fitsRight ? right : Math.max(workArea.x, settings.x - GUIDE_GAP - size.width);
  const y = Math.min(Math.max(settings.y, workArea.y), workArea.y + workArea.height - size.height);

  return { x: Math.round(x), y: Math.round(y) };
}
