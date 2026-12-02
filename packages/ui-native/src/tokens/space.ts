// space.ts -- the few distances the components lay out with, beside the system's own list and form metrics.

/** Gaps between the pieces of a row or a block, in points. */
export const SPACE = {
  /** The least gap: between two pieces that read as one, such as a count's two halves or a line under another. */
  TIGHT: 4,
  /** Between a row's columns. */
  ROW: 10,
  /** A screen's edge: where a row's mark, a page's words, and a pill row start. */
  EDGE: 16,
  /** Around a block of words on a page. */
  PAGE: 20,
  /** Above a group's head (`SECTION_LOOK.GROUP`), between the rows of the group before and its hairline, as Slack's Home parts its sections. */
  SECTION: 22,
  /** Above a message that opens a writer's run (`MessageRow`), as Slack parts one writer's messages from the next. */
  MESSAGE: 28,
  /** Inside a card, between its hairline and what it holds, as round 4 pads its cards, such as the one a step's calls stand in (`CallGroup`). */
  CARD: 16,
  /** Between capsules standing side by side, such as an Activity row's options. */
  CHIP: 8,
} as const;

/**
 * Between a glyph, a mark, a face, or a picture and the words it leads,
 * wherever a view of ours stands the two side by side, stepped by the size
 * the pair stands at, as the panel's gap steps by its component's size: the
 * smaller the words, the closer their mark. Its largest step is iOS's system
 * spacing between siblings (UIKit's `NSLayoutConstraint.systemSpacing`,
 * SwiftUI's default stack spacing), where a native `Label` in a row stands
 * its icon. A system menu or a button's own `Label` lays its own out.
 */
export const GLYPH_GAP = {
  /** A compact chip or badge, and a row's small meta line in the footnote or subheadline style: runs-on, a pull request's number, a comment count, a time, an Inbox row's ask line. */
  COMPACT: 4,
  /** A regular piece in the body style: a button, a capsule, a path, a group header. */
  REGULAR: 6,
  /** A row's words beside the mark or face that leads them, and a picker's picked value. */
  ROW: 8,
  /** A message's words beside its writer's face (`MessageRow`), wider than a row's beside its larger face, as Slack stands a message's words past its avatar. */
  MESSAGE: 12,
} as const;

/**
 * The widest a column of words reads well at, in points, near the readable
 * width iOS's own apps keep: a transcript in an iPad's or an unfolded Duo's
 * wide window centers its rows in it rather than running a line across the
 * whole screen.
 */
export const READING_WIDTH = 720;

/** The sizes the marks are drawn at, in points. */
export const MARK_SIZE = {
  /** The unread dot, in the row's margin: the strongest mark a row carries, as Mail's is. */
  UNREAD: 9,
  /** A row's end dot, such as a task's thread that needs you. */
  DOT: 6,
  /** The least side of a row's end count of what needs you (`NeedsYouDot`'s count), so one figure stands in a circle, as Slack's mention count does. */
  COUNT: 22,
  /** A row's leading mark, a status ring or an ask's glyph, and a chip's, sized to stand beside the body style's words. */
  GLYPH: 16,
  /** The column a row's leading mark stands centered in. */
  LEAD: 20,
  /** A Home or DMs row's leading mark, filling its own column: a task's status ring, a Manager's face, an agent's tile, as Slack's channel and DM rows stand theirs (round 4, Nov 27, 2026). */
  ROW_MARK: 24,
  /** A form's row's leading glyph, such as a Settings page's or an automation's, filling its own column, a little over the body style's words, as Settings' icons stand. */
  FORM_GLYPH: 17,
  /** A group's head glyph (`SECTION_LOOK.GROUP`), centered in the lead column, as large as the column. */
  SECTION_GLYPH: 20,
  /** A section's fold chevron at its head's end, a little under the head's words. */
  FOLD: 12,
  /** A writer's face or tile beside a message's name. */
  WRITER: 20,
  /** A message's writer's face, leading its run at the layout margin (`MessageRow`), as Slack stands a message's avatar, and who did what on an Activity row (`ActivityRow`). */
  MESSAGE_FACE: 36,
  /** The disc at an Activity row's face's corner holding the glyph of its kind, as an app icon's badge stands on its icon. */
  KIND_BADGE: 18,
  /** An avatar on its own, such as a person's on their page. */
  AVATAR: 28,
  /** A teammate's face among a row's end marks, and on a chip. */
  FACE: 16,
  /** A person's photo in a system menu's glyph place, as the glyphs beside it stand. */
  MENU_PHOTO: 20,
  /** The account's photo in a bar, inside the round glass the bar's other buttons stand in. */
  BAR_FACE: 32,
  /**
   * The same in a split view's column bar, such as a portrait iPad's list
   * column. Note that it is smaller, because iPadOS pads a column bar's items
   * more than the iPhone's bar does, so the bar's face there stood a fifth
   * wider than the ⋯ beside it.
   */
  COLUMN_BAR_FACE: 26,
  /** An app's icon heading an ask to use it, as the panel's app card stands it. */
  APP_ICON: 40,
  /** The play mark over a video's still, as large as a press iOS asks for, as Messages and Photos stand theirs. */
  VIDEO_PLAY: 44,
} as const;

/** How far a count's capsule (`NeedsYouDot`'s count) stands past its figures on each side, so two figures stand in a capsule rather than a squeezed circle. */
export const COUNT_INSET = 6;

/** How far a `KindBadge`'s fill stands past its word, in points, as Slack's APP badge stands. */
export const BADGE_INSET = { HORIZONTAL: 6, VERTICAL: 2 } as const;

/**
 * What stands under a message's words in a Manager's chat, measured from
 * round 4's approved Manager chat (the developer, Nov 27, 2026): its
 * reactions' capsules, then its thread's replies line, as Slack stands them.
 */
export const MESSAGE_FOOT = {
  /** Between the words and the capsules, and between two capsules, side by side or wrapped. */
  GAP: 6,
  /** A reaction capsule's height at the default text size: a subheadline line and its insets. */
  CHIP_HEIGHT: 28,
  /** A reaction capsule's emoji and count in from its ends. */
  CHIP_INSET: 10,
  /** Between two of a thread's repliers' faces on its replies line. */
  FACE_GAP: 2,
} as const;

/** The least a press stands as, in points, as Apple's guidelines ask of a target, whatever size its mark is drawn at. */
export const PRESS_SIZE = 44;

/** The least a list's row stands, in points: a press's least size, as iOS's own rows stood before iOS 26 raised them to about 52 pt and as round 4's layout draws them, so a row of one line stands on its own padding (`ROW_INSET.VERTICAL`). */
export const ROW_MIN_HEIGHT = PRESS_SIZE;

/** How far a row of the system's glass buttons stands clear of the scroll it runs in, above and below, so the glass's shadow is never cut. */
export const GLASS_SHADOW_ROOM = 2;

/** How tall a bar of glass at a screen's foot stands holding one line, such as the composer's pill: a press (`PRESS_SIZE`) with a hair of glass around it, as Messages' field stands. */
export const BAR_HEIGHT = 48;

/** How far the system's circle around a round button's mark stands past the mark, on each axis, in points, as a bordered or glass button's circle pads its label: the composer's Send and New task's floating button alike. */
export const ROUND_EDGE = 12;

/**
 * New task's round button floating over an iPhone's tab bar
 * (`FloatingAction`), as Slack stands its compose over its tabs (round 4,
 * Nov 28, 2026), in points.
 */
export const FLOATING_ACTION = {
  /** The round's side: past a press (`PRESS_SIZE`), as the one act a tab's list is for. */
  SIZE: 56,
  /** Its glyph, past a row's, so it fills the round as a bar's glyph fills its glass. */
  GLYPH: 24,
} as const;

/** How round the bordered pieces stand: a card, such as an ask's or a pull request's, and a tag. */
export const RADIUS = {
  CARD: 14,
  TAG: 6,
  /** A selected row's fill, set in from its column's edges, as Mail's selected mailbox and message stand. */
  SIDEBAR_ROW: 10,
  /** A block set into words: a code block, a table, a picture, a video, a draft. */
  BLOCK: 8,
  /** A kind's badge after a name (`KindBadge`), as Slack rounds its APP badge. */
  BADGE: 4,
  /** A tile a press stands on: a file's chip, a choice's media, an attached picture. */
  TILE: 12,
} as const;

/**
 * The system's layout margins, in points: where a list row's content starts
 * and ends, as UIKit's `systemMinimumLayoutMargins` stand them, 16 pt in an
 * iPhone's narrow window and 20 pt in a Plus or Pro Max's, an iPhone on its
 * side, and every iPad window, its split view's columns included. Apple's
 * `contentMargins(for: .container)` reads them "from 16 to 20 points on
 * iPhone"; `layout-margin.ts` picks between them by the window's width.
 */
export const LAYOUT_MARGIN = {
  NARROW: 16,
  WIDE: 20,
  /** The least window width, in points, that takes the wide margin: the iPhone Plus's 414, where the 402 pt iPhone Pro keeps the narrow one. */
  WIDE_MIN_WIDTH: 414,
} as const;

/**
 * A row's layout across the screen, measured from Mail's Inbox (Apple's iOS
 * 18 Mail screenshot, 393 pt wide): the unread dot in the margin, its
 * trailing edge on the layout margin and its center 11.5 pt in, the leading
 * mark past an 8 pt gutter after it (Mail's photo starts at 24 pt on a
 * 16 pt margin), and the words, where the row's hairline starts, so every
 * row's text and rule line up whatever its mark. Each is counted from the
 * layout margin (`useRowInset`), never from the screen's edge.
 */
export const ROW_INSET = {
  /** Between the unread dot, whose trailing edge stands on the layout margin, and the leading mark: Mail's gutter, UIKit's standard 8 pt between siblings. */
  GUTTER: 8,
  /** A row's top and bottom, so a row of one line in the body style stands 44 pt tall, as iOS's own list rows stand. */
  VERTICAL: 11,
  /** A Home or DMs row's top and bottom, so a row of one line led by its 24 pt mark, which stands taller than the body style's line, stands 44 pt tall too. */
  MARKED_VERTICAL: (PRESS_SIZE - MARK_SIZE.ROW_MARK) / 2,
  /** An Inbox thread's top and bottom, as Mail's message rows stand: its sender, subject and preview (17, 15 and 15 pt, ours too) in a 78 pt row, 8 pt over and under their lines. */
  THREAD_VERTICAL: 8,
  /** Between an Inbox thread's title and the line under it, as Mail's subject sits under its sender. */
  THREAD_LINE_GAP: 3,
  /** Between an Inbox thread's title and its preview where its task leads it, as the panel's description stands 2 px under its title, the task's line and the title standing flush. */
  THREAD_PREVIEW_GAP: 2,
  /** An Activity row's top and bottom, with no hairline between rows, as round 4 parts them by air alone. */
  ACTIVITY_VERTICAL: 12,
  /** Between an Activity row's lines: who did what, its task, its preview. */
  ACTIVITY_LINE_GAP: 2,
  /**
   * Between the column's edge and a selected row's rounded fill, so the fill
   * stands set in, as Mail's selected message does. Note that it stays under
   * the dot's leading inset, the layout margin less the dot, which the row
   * pads by that less `FILL` inside the fill, so the unread dot always stands
   * inside it, whatever size the dot is drawn at.
   */
  FILL: SPACE.TIGHT / 2,
} as const;

/**
 * The columns a row's leading mark stands in, which a section's header over
 * such rows stands its own lead in (`ListSection`'s `leadColumn`), so the
 * header's mark is the rows' size, centered on theirs, and its title starts
 * where theirs do: how far past the layout margin the column starts, how wide
 * it is, and how large a header's mark in it is drawn, each before Dynamic
 * Type scales it. A row and its header read the same column, so neither
 * holds an offset of its own.
 */
export const LEAD_COLUMN = {
  /** A task's or a thread's row: past the unread dot's gutter (`useRowInset`'s `lead`), its 16 pt mark centered in a 20 pt column, a header's a little smaller beside its small words. */
  ROW: { gutter: ROW_INSET.GUTTER, width: MARK_SIZE.LEAD, mark: MARK_SIZE.GLYPH - 2 },
  /** A task's, a Manager's or an agent's row on Home, in DMs, and in the iPad's sidebar (`TaskRow`): at the layout margin, as Slack's channel rows stand their marks, its 24 pt mark filling its column. */
  TASK: { gutter: 0, width: MARK_SIZE.ROW_MARK, mark: MARK_SIZE.ROW_MARK },
  /** A form's row, such as an automation's: at the layout margin, the row's 17 pt glyph filling its column. */
  FORM: { gutter: 0, width: MARK_SIZE.FORM_GLYPH, mark: MARK_SIZE.FORM_GLYPH },
  /** Everything an iPad's own sidebar leads with, where the system's insets set the row in: a place's glyph, a task's ring, a Manager's face, a group head's glyph and the workspace's tile, each centered in the one column a task's 24 pt mark fills, as a sidebar's labels stand their icons in one column, so every title starts on one line. */
  SIDEBAR: { gutter: 0, width: MARK_SIZE.ROW_MARK, mark: MARK_SIZE.ROW_MARK },
} as const;

export type LeadColumn = (typeof LEAD_COLUMN)[keyof typeof LEAD_COLUMN];
