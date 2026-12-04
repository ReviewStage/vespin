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

const SETTINGS_SIDEBAR = 190;
const SETTINGS_TOOLBAR = 48;
const SETTINGS_INSET = 6;
const GUIDE_ICON = { top: 24, edge: 64 } as const;

export function settingsListPane(settings: Rect): Rect {
  return {
    x: settings.x + SETTINGS_SIDEBAR,
    y: settings.y + SETTINGS_TOOLBAR,
    width: settings.width - SETTINGS_SIDEBAR - SETTINGS_INSET,
    height: settings.height - SETTINGS_TOOLBAR - SETTINGS_INSET,
  };
}

export function guideIconRect(guide: GuidePoint, guideWidth: number): Rect {
  return {
    x: guide.x + (guideWidth - GUIDE_ICON.edge) / 2,
    y: guide.y + GUIDE_ICON.top,
    width: GUIDE_ICON.edge,
    height: GUIDE_ICON.edge,
  };
}

export function rectWithin(rect: Rect, origin: GuidePoint): Rect {
  return { ...rect, x: rect.x - origin.x, y: rect.y - origin.y };
}
