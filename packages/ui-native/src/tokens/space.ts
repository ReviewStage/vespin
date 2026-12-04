export const SPACE = {
  TIGHT: 4,
  ROW: 10,
  EDGE: 16,
  PAGE: 20,
  SECTION: 22,
  MESSAGE: 28,
  CARD: 16,
  CHIP: 8,
} as const;

export const GLYPH_GAP = {
  COMPACT: 4,
  REGULAR: 6,
  ROW: 8,
  MESSAGE: 12,
} as const;

export const READING_WIDTH = 720;

export const MARK_SIZE = {
  UNREAD: 9,
  DOT: 6,
  COUNT: 22,
  GLYPH: 16,
  LEAD: 20,
  ROW_MARK: 24,
  FORM_GLYPH: 17,
  SECTION_GLYPH: 20,
  FOLD: 12,
  WRITER: 20,
  MESSAGE_FACE: 36,
  KIND_BADGE: 18,
  AVATAR: 28,
  FACE: 16,
  MENU_PHOTO: 20,
  BAR_FACE: 32,
  COLUMN_BAR_FACE: 26,
  APP_ICON: 40,
  VIDEO_PLAY: 44,
} as const;

export const COUNT_INSET = 6;

export const BADGE_INSET = { HORIZONTAL: 6, VERTICAL: 2 } as const;

export const MESSAGE_FOOT = {
  GAP: 6,
  CHIP_HEIGHT: 28,
  CHIP_INSET: 10,
  FACE_GAP: 2,
} as const;

export const PRESS_SIZE = 44;

export const ROW_MIN_HEIGHT = PRESS_SIZE;

export const GLASS_SHADOW_ROOM = 2;

export const BAR_HEIGHT = 48;

export const ROUND_EDGE = 12;

export const FLOATING_ACTION = {
  SIZE: 56,
  GLYPH: 24,
} as const;

export const RADIUS = {
  CARD: 14,
  TAG: 6,
  SIDEBAR_ROW: 10,
  BLOCK: 8,
  BADGE: 4,
  TILE: 12,
} as const;

export const LAYOUT_MARGIN = {
  NARROW: 16,
  WIDE: 20,
  WIDE_MIN_WIDTH: 414,
} as const;

export const ROW_INSET = {
  GUTTER: 8,
  VERTICAL: 11,
  MARKED_VERTICAL: (PRESS_SIZE - MARK_SIZE.ROW_MARK) / 2,
  THREAD_VERTICAL: 8,
  THREAD_LINE_GAP: 3,
  THREAD_PREVIEW_GAP: 2,
  ACTIVITY_VERTICAL: 12,
  ACTIVITY_LINE_GAP: 2,
  FILL: SPACE.TIGHT / 2,
} as const;

export const LEAD_COLUMN = {
  ROW: { gutter: ROW_INSET.GUTTER, width: MARK_SIZE.LEAD, mark: MARK_SIZE.GLYPH - 2 },
  TASK: { gutter: 0, width: MARK_SIZE.ROW_MARK, mark: MARK_SIZE.ROW_MARK },
  FORM: { gutter: 0, width: MARK_SIZE.FORM_GLYPH, mark: MARK_SIZE.FORM_GLYPH },
  SIDEBAR: { gutter: 0, width: MARK_SIZE.ROW_MARK, mark: MARK_SIZE.ROW_MARK },
} as const;

export type LeadColumn = (typeof LEAD_COLUMN)[keyof typeof LEAD_COLUMN];
