export const PLATFORM = { WEB: "WEB", IOS: "IOS" };

export const SPACE = [
  { VALUE: 0, WEB: "0" },
  { VALUE: 2, WEB: "2", IOS: "S0_5", OFF_GRID: true },
  { VALUE: 4, WEB: "4", IOS: "S1" },
  { VALUE: 6, WEB: "6", IOS: "S1_5", OFF_GRID: true },
  { VALUE: 8, WEB: "8", IOS: "S2" },
  { VALUE: 10, WEB: "10", IOS: "S2_5", OFF_GRID: true },
  { VALUE: 12, WEB: "12", IOS: "S3" },
  { VALUE: 14, IOS: "S3_5", OFF_GRID: true },
  { VALUE: 16, WEB: "16", IOS: "S4" },
  { VALUE: 18, IOS: "S4_5", OFF_GRID: true },
  { VALUE: 20, WEB: "20", IOS: "S5" },
  { VALUE: 22, IOS: "S5_5", OFF_GRID: true },
  { VALUE: 24, WEB: "24", IOS: "S6" },
  { VALUE: 28, IOS: "S7", OFF_GRID: true },
  { VALUE: 30, IOS: "S7_5", OFF_GRID: true },
  { VALUE: 32, WEB: "32", IOS: "S8" },
  { VALUE: 40, WEB: "40", IOS: "S10" },
  { VALUE: 48, WEB: "48", IOS: "S12" },
  { VALUE: 64, WEB: "64" },
  { VALUE: 96, WEB: "96" },
];

export const RADIUS = [
  { VALUE: 4, IOS: "BADGE", OFF_GRID: true },
  { VALUE: 6, WEB: "6", IOS: "S" },
  { VALUE: 8, WEB: "8", IOS: "BLOCK", OFF_GRID: true },
  { VALUE: 10, WEB: "10", IOS: "M" },
  { VALUE: 12, WEB: "12", IOS: "TILE", OFF_GRID: true },
  { VALUE: 14, WEB: "14", IOS: "L" },
  { VALUE: 16, WEB: "16" },
  { VALUE: 20, WEB: "20" },
  { VALUE: 24, IOS: "CARD", OFF_GRID: true },
  { VALUE: { WEB: 9999, IOS: 999 }, WEB: "full", IOS: "PILL" },
];

export const ICON = [12, 16, 20, 40];

export const WEIGHT = { REGULAR: 400, MEDIUM: 500, SEMIBOLD: 600, BOLD: 700 };

export const FONT = { TEXT: "Geist", MONOSPACE: "Geist Mono" };

export const IOS_TEXT_SIZE = {
  TITLE_2: 22,
  TITLE_3: 20,
  HEADLINE: 17,
  BODY: 17,
  CALLOUT: 16,
  SUBHEADLINE: 15,
  FOOTNOTE: 13,
  CAPTION: 12,
};

export const IOS_LINE_HEIGHT = { SCALE: 1.193, MESSAGE: 25, INBOX_PREVIEW: 20 };
