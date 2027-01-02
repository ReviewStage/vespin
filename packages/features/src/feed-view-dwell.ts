const VIEW_SHARE = 0.5;

export function standsInView(y: number, height: number, viewport: number): boolean {
  if (height <= 0) return false;
  const shown = Math.min(y + height, viewport) - Math.max(y, 0);

  return shown >= Math.min(height, viewport) * VIEW_SHARE;
}
