import { type GuidedPermission, MAC_PERMISSION } from "@repo/settings/mac-permissions";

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

const SETTINGS_LIST = { left: 252, right: 20, top: 133, bottom: 0 } as const;

const SHORT_DESCRIBED_TOP = 119;

const GUIDE_ICON = { top: 24, edge: 64 } as const;

export function settingsListPane(settings: Rect, permission: GuidedPermission | undefined): Rect {
  const top =
    permission === MAC_PERMISSION.SCREEN_RECORDING ? SHORT_DESCRIBED_TOP : SETTINGS_LIST.top;

  return {
    x: settings.x + SETTINGS_LIST.left,
    y: settings.y + top,
    width: settings.width - SETTINGS_LIST.left - SETTINGS_LIST.right,
    height: settings.height - top - SETTINGS_LIST.bottom,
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
