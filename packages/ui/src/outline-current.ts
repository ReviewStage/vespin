export interface OutlineView {
  readonly line: number;
  readonly bottom: number;
  readonly atEnd: boolean;
}

export const NO_OUTLINE_HEADING = -1;

export function outlineCurrentAt(tops: readonly number[], view: OutlineView): number {
  const passed = tops.findLastIndex((top) => top <= view.line);

  if (!view.atEnd) return passed;
  const shown = tops.findLastIndex((top) => top < view.bottom);

  return Math.max(passed, shown);
}
