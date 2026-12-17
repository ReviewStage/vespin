export const TYPE_ROLE = {
  ROW_LEAD: "headline",
  ROW_SUBJECT: "subheadline",
  ROW_TITLE: "body",
  ROW_LINE: "subheadline",
  TIME: "footnote",
  TAG: "footnote",
  ROW_TAG: "subheadline",
  GROUP_HEADER: "footnote",
  COUNT: "footnote",
  BADGE: "caption2",
  SECTION_HEAD: "body",
  SCREEN_TITLE: "headline",
  PAGE_HEADING: "title3",
  SIDEBAR_TITLE: "body",
  SIDEBAR_HEAD: "body",
  WRITER: "body",
  BAR_TITLE: "title2",
  INBOX_TITLE: "callout",
  INBOX_CONTEXT: "footnote",
  INBOX_PREVIEW: "subheadline",
} as const;

export type TypeRole = (typeof TYPE_ROLE)[keyof typeof TYPE_ROLE];

export const MONOSPACE_FONT = "Geist Mono";

export const LINE_HEIGHT_SCALE = 1.193;

export const TEXT_FONT = "Geist";

export const TEXT_SIZE = {
  TITLE_2: 22,
  TITLE_3: 20,
  HEADLINE: 17,
  BODY: 17,
  CALLOUT: 16,
  SUBHEADLINE: 15,
  FOOTNOTE: 13,
  CAPTION: 12,
} as const;

export const PROSE_SIZE = TEXT_SIZE.BODY;

export const ROLE_SIZE = {
  ROW_TITLE: TEXT_SIZE.BODY,
  WRITER: TEXT_SIZE.CALLOUT,
  ROW_LINE: TEXT_SIZE.SUBHEADLINE,
  TIME: TEXT_SIZE.FOOTNOTE,
  STAMP: TEXT_SIZE.CAPTION,
  MESSAGE: { SIZE: TEXT_SIZE.BODY, LINE_HEIGHT: 25 },
  INBOX_PREVIEW: { SIZE: TEXT_SIZE.SUBHEADLINE, LINE_HEIGHT: 20 },
} as const;

export const BAR_TITLE = {
  SCREEN: { fontFamily: TEXT_FONT, fontSize: TEXT_SIZE.HEADLINE, fontWeight: "600" },
  PATH: { fontFamily: TEXT_FONT, fontSize: TEXT_SIZE.FOOTNOTE, fontWeight: "500" },
  LEADING: { fontFamily: TEXT_FONT, fontSize: TEXT_SIZE.TITLE_2, fontWeight: "700" },
} as const;

export const ACCESSIBILITY_SCALE = 1.4;
