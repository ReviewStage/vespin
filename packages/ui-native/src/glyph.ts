import { ALERT_KIND, type AlertKind } from "@repo/brand/markdown-alert";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import { DEVICE_PLATFORM, type DevicePlatform } from "@repo/features/device-agent-wire";
import { glyphKey } from "@repo/features/section-icon-model";
import {
  knownTaskSectionIcon,
  type LooseTaskSectionIcon,
  TASK_SECTION_GLYPH,
  TASK_SECTION_ICON_KIND,
  type TaskSectionGlyph,
  type TaskSectionIcon,
} from "@repo/features/task-section-wire";
import { WORKING_STYLE, type WorkingStyle } from "@repo/settings";
import {
  WRITING_BLOCK,
  WRITING_INSERT,
  WRITING_MARK,
  type WritingAction,
} from "@repo/settings/shortcuts";
import type { SfSymbol } from "./sf-symbol.js";
import type { StatusTone } from "./tokens/colors.js";
import { EVERY_LUCIDE_SYMBOL } from "./tokens/every-lucide-symbol.js";
import { LUCIDE_SYMBOL } from "./tokens/lucide-symbols.js";
import { PRODUCT_MARK_SYMBOL } from "./tokens/product-mark-symbol.js";
import {
  TASK_PRIORITY_BARS_SYMBOL,
  TASK_PRIORITY_SYMBOL,
  TASK_STATUS_SYMBOL,
  UNASSIGNED_SEAT_OPACITY,
  UNASSIGNED_SYMBOL,
} from "./tokens/task-status-symbols.js";

declare const GLYPH_NAME: unique symbol;

export type Glyph = string & { readonly [GLYPH_NAME]: true };

export type LucideSymbol = (typeof LUCIDE_SYMBOL)[keyof typeof LUCIDE_SYMBOL];

// SAFETY: a symbol set's name is a glyph's name; this table is where glyphs are minted.
const lucide = (name: LucideSymbol): Glyph => name as Glyph;

function catalogLucide(name: string): Glyph {
  if (!EVERY_LUCIDE_SYMBOL.includes(name))
    throw new Error(`The asset catalog holds no Lucide glyph "${name}".`);

  // SAFETY: a name the catalog holds a symbol set of is a glyph's name, minted here as `lucide` mints the table's.
  return name as Glyph;
}

// SAFETY: a symbol set's name is a glyph's name; this table is where glyphs are minted.
const statusMark = (name: (typeof TASK_STATUS_SYMBOL)[keyof typeof TASK_STATUS_SYMBOL]): Glyph =>
  name as Glyph;

// SAFETY: a symbol set's name is a glyph's name; this table is where glyphs are minted.
const priorityMark = (
  name:
    | (typeof TASK_PRIORITY_SYMBOL)[keyof typeof TASK_PRIORITY_SYMBOL]
    | typeof TASK_PRIORITY_BARS_SYMBOL,
): Glyph => name as Glyph;

// SAFETY: a symbol set's name is a glyph's name; this table is where glyphs are minted.
const unassignedMark = (name: (typeof UNASSIGNED_SYMBOL)[keyof typeof UNASSIGNED_SYMBOL]): Glyph =>
  name as Glyph;

// SAFETY: a symbol set's name is a glyph's name; this table is where glyphs are minted.
const productMark = (name: typeof PRODUCT_MARK_SYMBOL): Glyph => name as Glyph;

// SAFETY: an SF Symbol's name is a glyph's name; this table is where glyphs are minted.
const system = (name: SfSymbol): Glyph => name as Glyph;

export const GLYPH = {
  ACTIVITY: lucide(LUCIDE_SYMBOL.BELL),
  INBOX: lucide(LUCIDE_SYMBOL.INBOX),
  DRAFTS_AND_SENT: lucide(LUCIDE_SYMBOL.SEND),
  DMS: lucide(LUCIDE_SYMBOL.MESSAGES_SQUARE),
  TASK: lucide(LUCIDE_SYMBOL.LIST_TODO),
  SEARCH: system("magnifyingglass"),
  NEW_TASK: system("square.and.pencil"),
  SHOW_SIDEBAR: system("sidebar.leading"),
  SETTINGS: system("gear"),
  HOME: lucide(LUCIDE_SYMBOL.HOUSE),
  CATCH_UP: lucide(LUCIDE_SYMBOL.PLAY),
  UNREAD: lucide(LUCIDE_SYMBOL.CIRCLE_DOT),
  AUTOMATION: lucide(LUCIDE_SYMBOL.ZAP),
  ADMIN: lucide(LUCIDE_SYMBOL.SHIELD_USER),
  WORKSPACE: lucide(LUCIDE_SYMBOL.BUILDING_COMPLEX),
  MAKE_OWNER: lucide(LUCIDE_SYMBOL.CROWN),
  AGENT: lucide(LUCIDE_SYMBOL.ORBIT),
  PAGE: lucide(LUCIDE_SYMBOL.APP_WINDOW),
  COMMENT: lucide(LUCIDE_SYMBOL.MESSAGE_SQUARE),
  REACT: lucide(LUCIDE_SYMBOL.FACE_SLIGHTLY_SMILING_PLUS),
  THREAD: lucide(LUCIDE_SYMBOL.MESSAGES_SQUARE),
  RELATIONS: lucide(LUCIDE_SYMBOL.NETWORK),
  SUB_TASK: lucide(LUCIDE_SYMBOL.LIST_TREE),
  SHOW_WORK: lucide(LUCIDE_SYMBOL.LIST_TREE),
  PARENT_TASK: lucide(LUCIDE_SYMBOL.CORNER_LEFT_UP),
  BLOCKED_BY: lucide(LUCIDE_SYMBOL.OCTAGON_MINUS),
  BLOCKS: lucide(LUCIDE_SYMBOL.HAND),
  HEADING: lucide(LUCIDE_SYMBOL.HEADING),
  CHANGES: lucide(LUCIDE_SYMBOL.FILE_DIFF),
  USAGE: catalogLucide("Gauge"),
  KEY: catalogLucide("KeyRound"),
  CHECKS: catalogLucide("ClipboardCheck"),
  CLOSED_CHIP: catalogLucide("Lock"),
  PRIVATE: catalogLucide("Lock"),
  SKIP: catalogLucide("ArrowRight"),
  CHAPTERS: catalogLucide("BookBookmark"),
  ISSUE: lucide(LUCIDE_SYMBOL.CIRCLE_DOT),
  FILE: lucide(LUCIDE_SYMBOL.FILE),
  FILE_TEXT: lucide(LUCIDE_SYMBOL.FILE_TEXT),
  FOLDER: lucide(LUCIDE_SYMBOL.FOLDER),
  REPOSITORY: lucide(LUCIDE_SYMBOL.FOLDER_GIT),
  NO_REPOSITORY: lucide(LUCIDE_SYMBOL.FOLDER_X),
  SKILL: lucide(LUCIDE_SYMBOL.BOOK_OPEN),
  MEMORY: lucide(LUCIDE_SYMBOL.LIGHTBULB),
  CLOUD: lucide(LUCIDE_SYMBOL.CLOUD),
  HOST: lucide(LUCIDE_SYMBOL.SERVER),
  MAC: lucide(LUCIDE_SYMBOL.LAPTOP),
  ISSUE_OPEN: lucide(LUCIDE_SYMBOL.CIRCLE_DOT),
  ISSUE_CLOSED: lucide(LUCIDE_SYMBOL.CIRCLE_CHECK),
  ISSUE_NOT_PLANNED: lucide(LUCIDE_SYMBOL.CIRCLE_SLASH),
  COMPUTER_USE: lucide(LUCIDE_SYMBOL.MOUSE_POINTER_CLICK),
  PLUG: lucide(LUCIDE_SYMBOL.PLUG),
  NOTIFICATIONS: system("bell"),
  ENVIRONMENT: lucide(LUCIDE_SYMBOL.CLOUD_COG),
  EXPERIMENTAL: lucide(LUCIDE_SYMBOL.FLASK_CONICAL),
  ABOUT: system("info.circle"),
  WHATS_NEW: lucide(LUCIDE_SYMBOL.SCROLL_TEXT),
  HELP: system("questionmark.circle"),
  DEVELOPER: catalogLucide("Hammer"),
  FEEDBACK: lucide(LUCIDE_SYMBOL.MESSAGE_SQUARE),
  EMAIL: system("envelope"),
  STAR: lucide(LUCIDE_SYMBOL.STAR),
  GLOBE: system("globe"),
  BROWSER: lucide(LUCIDE_SYMBOL.APP_WINDOW_MAC),
  DATE: system("calendar"),
  PERSON: system("person"),
  INDENT: lucide(LUCIDE_SYMBOL.LIST_INDENT_INCREASE),
  OUTDENT: lucide(LUCIDE_SYMBOL.LIST_INDENT_DECREASE),
  PEOPLE: system("person.2"),
  FOLLOW: system("eye"),
  UNFOLLOW: system("eye.slash"),
  IMAGE: lucide(LUCIDE_SYMBOL.IMAGE),
  TERMINAL: lucide(LUCIDE_SYMBOL.TERMINAL),
  PULL_REQUEST: lucide(LUCIDE_SYMBOL.GIT_PULL_REQUEST),
  PULL_REQUEST_DRAFT: lucide(LUCIDE_SYMBOL.GIT_PULL_REQUEST_DRAFT),
  PULL_REQUEST_CLOSED: lucide(LUCIDE_SYMBOL.GIT_PULL_REQUEST_CLOSED),
  MERGED: lucide(LUCIDE_SYMBOL.GIT_MERGE),
  BRANCH: lucide(LUCIDE_SYMBOL.GIT_BRANCH),
  STACK: lucide(LUCIDE_SYMBOL.LAYERS),
  DECIDE: lucide(LUCIDE_SYMBOL.SPLIT),
  DO: lucide(LUCIDE_SYMBOL.SQUARE_CHECK),
  ANSWER: lucide(LUCIDE_SYMBOL.PEN_LINE),
  RESOLVED: lucide(LUCIDE_SYMBOL.CIRCLE_CHECK),
  FAILED: lucide(LUCIDE_SYMBOL.CIRCLE_ALERT),
  NOT_FOUND: lucide(LUCIDE_SYMBOL.SEARCH_X),
  OFFLINE: lucide(LUCIDE_SYMBOL.WIFI_OFF),
  CATCHING_UP: catalogLucide("RefreshCw"),
  TIME: system("clock"),
  LATER: lucide(LUCIDE_SYMBOL.BOOKMARK),
  TOMORROW: system("sunrise"),
  QUEUED: lucide(LUCIDE_SYMBOL.LIST_END),
  STATUS: lucide(LUCIDE_SYMBOL.CIRCLE_DASHED),
  CHECK: lucide(LUCIDE_SYMBOL.CHECK),
  CHECK_SKIPPED: lucide(LUCIDE_SYMBOL.CIRCLE_SLASH),
  ASK_FIRST: lucide(LUCIDE_SYMBOL.HAND),
  AUTO_APPROVE: lucide(LUCIDE_SYMBOL.SHIELD_ELLIPSIS),
  FULL_ACCESS: lucide(LUCIDE_SYMBOL.SHIELD_ALERT),
  WORKING_STYLE_CHECK_WITH_ME: catalogLucide("UserCheck"),
  WORKING_STYLE_BALANCED: catalogLucide("Scale"),
  WORKING_STYLE_AUTONOMOUS: lucide(LUCIDE_SYMBOL.ZAP),
  ADD: system("plus"),
  MORE: system("ellipsis"),
  SEND: system("arrow.up"),
  DICTATE: system("mic"),
  TALK: lucide(LUCIDE_SYMBOL.AUDIO_LINES),
  MICROPHONE: system("mic"),
  MICROPHONE_MUTED: system("mic.slash"),
  SPEAKER: system("speaker.wave.2"),
  SPEAKER_MUTED: system("speaker.slash"),
  END_CALL: system("phone.down"),
  KEYBOARD: system("keyboard"),
  ATTACH: system("paperclip"),
  CAMERA: system("camera"),
  PHOTO_LIBRARY: system("photo.on.rectangle"),
  CHOOSE_FILES: system("folder"),
  DRAWER: system("square.grid.2x2"),
  OPTIONS: lucide(LUCIDE_SYMBOL.SLIDERS_HORIZONTAL),
  REMOVE: system("xmark"),
  DELETE: system("trash"),
  DISCONNECT: catalogLucide("Unplug"),
  RENAME: system("pencil"),
  CHANGE_FACE: catalogLucide("FaceSlightlySmiling"),
  EDIT: system("pencil"),
  WRITE: lucide(LUCIDE_SYMBOL.FILE_PEN),
  COPY: system("doc.on.doc"),
  REPLY_IN_THREAD: catalogLucide("MessageSquareText"),
  SAVE: system("square.and.arrow.down"),
  LINK: system("link"),
  UNLINK: lucide(LUCIDE_SYMBOL.UNLINK),
  WEBHOOK: catalogLucide("Webhook"),
  EMOJI_LEAD: catalogLucide("ClockFading"),
  EMOJI_SMILEYS_PEOPLE: catalogLucide("FaceSlightlySmiling"),
  EMOJI_NATURE: catalogLucide("Leaf"),
  EMOJI_FOOD: catalogLucide("Coffee"),
  EMOJI_TRAVEL: catalogLucide("CarFront"),
  EMOJI_ACTIVITIES: catalogLucide("Volleyball"),
  EMOJI_OBJECTS: catalogLucide("Lamp"),
  EMOJI_SYMBOLS: lucide(LUCIDE_SYMBOL.HEART),
  EMOJI_FLAGS: lucide(LUCIDE_SYMBOL.FLAG),
  OPEN: lucide(LUCIDE_SYMBOL.MAXIMIZE_2),
  OPEN_EXTERNALLY: system("safari"),
  PIN: system("pin"),
  UNPIN: system("pin.slash"),
  MARK_READ: system("envelope.open"),
  MARK_UNREAD: system("envelope.badge"),
  DRAFT_EMAIL: lucide(LUCIDE_SYMBOL.MAIL),
  DRAFT_WRITTEN: lucide(LUCIDE_SYMBOL.PEN_LINE),
  DRAFT_SLACK: system("bubble.left"),
  REPLY: system("arrowshape.turn.up.left"),
  SELECT: system("checkmark.circle"),
  ARCHIVE: system("archivebox"),
  UNARCHIVE: system("tray.and.arrow.up"),
  MOVE: system("folder"),
  COMPACTED: catalogLucide("FoldVertical"),
  NEW_SESSION: catalogLucide("Eraser"),
  MOVED: lucide(LUCIDE_SYMBOL.FOLDER_INPUT),
  CONNECTION_LOST: catalogLucide("Unplug"),
  GOAL: catalogLucide("Target"),
  GOAL_MET: lucide(LUCIDE_SYMBOL.CIRCLE_CHECK),
  GOAL_BLOCKED: lucide(LUCIDE_SYMBOL.CIRCLE_SLASH),
  GOAL_PAUSED: lucide(LUCIDE_SYMBOL.PAUSE),
  GOAL_RESUMED: lucide(LUCIDE_SYMBOL.PLAY),
  SUGGEST: lucide(LUCIDE_SYMBOL.CORNER_DOWN_RIGHT),
  STARTED: lucide(LUCIDE_SYMBOL.CORNER_DOWN_RIGHT),
  STEER: lucide(LUCIDE_SYMBOL.CORNER_DOWN_RIGHT),
  MOVE_UP: system("arrow.up"),
  MOVE_DOWN: system("arrow.down"),
  NEW_ABOVE: system("arrow.up"),
  ADD_SECTION: system("folder.badge.plus"),
  REMOVE_FROM_SECTION: system("folder.badge.minus"),
  MANAGER: catalogLucide("BriefcaseBusiness"),
  CHANGE_ICON: catalogLucide("FaceSlightlySmilingPlus"),
  NEW_THREAD: lucide(LUCIDE_SYMBOL.MESSAGE_SQUARE_PLUS),
  NEW_FILE: lucide(LUCIDE_SYMBOL.FILE_PLUS),
  NEW_ISSUE: lucide(LUCIDE_SYMBOL.CIRCLE_PLUS),
  INVITE: system("person.badge.plus"),
  UNDO: system("arrow.uturn.backward"),
  RETRY: system("arrow.clockwise"),
  RESTORE: system("arrow.counterclockwise"),
  HISTORY: lucide(LUCIDE_SYMBOL.ROTATE_CCW_CLOCK),
  EDIT_MESSAGE: system("pencil"),
  REWIND: system("arrow.counterclockwise"),
  FORK: lucide(LUCIDE_SYMBOL.SPLIT),
  CONTINUE: lucide(LUCIDE_SYMBOL.CORNER_DOWN_RIGHT),
  UPDATE: lucide(LUCIDE_SYMBOL.CIRCLE_ARROW_UP),
  RUN: lucide(LUCIDE_SYMBOL.PLAY),
  PLAY: system("play"),
  PAUSE: system("pause"),
  STOP: system("stop.circle"),
  WAIT: lucide(LUCIDE_SYMBOL.HOURGLASS),
  SLEEP: lucide(LUCIDE_SYMBOL.TIMER),
  WAKE: lucide(LUCIDE_SYMBOL.ALARM_CLOCK_CHECK),
  WAKE_OFF: lucide(LUCIDE_SYMBOL.ALARM_CLOCK_OFF),
  CARRY_ON: catalogLucide("StepForward"),
  MESSAGE: lucide(LUCIDE_SYMBOL.SEND),
  TODOS: lucide(LUCIDE_SYMBOL.LIST_CHECKS),
  TODO_PENDING: lucide(LUCIDE_SYMBOL.CIRCLE),
  TODO_IN_PROGRESS: catalogLucide("CircleDotDashed"),
  TODO_DONE: lucide(LUCIDE_SYMBOL.CIRCLE_CHECK),
  LIST: lucide(LUCIDE_SYMBOL.LAYOUT_LIST),
  READ: lucide(LUCIDE_SYMBOL.SCROLL_TEXT),
  MODELS: lucide(LUCIDE_SYMBOL.CPU),
  TOOL: lucide(LUCIDE_SYMBOL.WRENCH),
  THOUGHT: catalogLucide("Brain"),
  SIGN_OUT: system("rectangle.portrait.and.arrow.right"),
  SIDEBAR: lucide(LUCIDE_SYMBOL.PANEL_LEFT),
  SCHEDULES: lucide(LUCIDE_SYMBOL.CALENDAR_CLOCK),
  SCHEDULE_TRIGGER: lucide(LUCIDE_SYMBOL.CLOCK),
  SCHEDULE_ADD: lucide(LUCIDE_SYMBOL.CALENDAR_PLUS),
  SCHEDULE_EDIT: lucide(LUCIDE_SYMBOL.CALENDAR_COG),
  SCHEDULE_DELETE: lucide(LUCIDE_SYMBOL.CALENDAR_X),
  SCHEDULE_RUN: lucide(LUCIDE_SYMBOL.CALENDAR_CHECK),
  JUMP_DOWN: system("arrow.down"),
  FOLDED: lucide(LUCIDE_SYMBOL.CHEVRON_RIGHT),
  UNFOLDED: lucide(LUCIDE_SYMBOL.CHEVRON_DOWN),
  PREVIOUS_ITEM: system("chevron.up"),
  NEXT_ITEM: system("chevron.down"),
  SHARE: system("square.and.arrow.up"),
  SELECT_TEXT: system("selection.pin.in.out"),
  RAW_TEXT: lucide(LUCIDE_SYMBOL.CODE),
  CLOSE: system("xmark"),
  CLEAR_FIELD: system("xmark.circle.fill"),
  EXPAND: system("arrow.up.left.and.arrow.down.right"),
  COLLAPSE: system("arrow.down.right.and.arrow.up.left"),
  FILTER: system("line.3.horizontal.decrease"),
  DISCLOSURE: system("chevron.forward"),
  BACK: system("chevron.backward"),
  GOES_OUT: system("arrow.up.forward"),
  MENU_OPENS: system("chevron.up.chevron.down"),
  FILTER_OPENS: system("chevron.down"),
  STOP_TURN: system("stop.fill"),
  VIDEO_PLAY: system("play.circle.fill"),
  CONFIRM: system("checkmark"),
  STATUS_BACKLOG: statusMark(TASK_STATUS_SYMBOL.BACKLOG),
  STATUS_TODO: statusMark(TASK_STATUS_SYMBOL.TODO),
  STATUS_IN_PROGRESS: statusMark(TASK_STATUS_SYMBOL.IN_PROGRESS),
  STATUS_DONE: statusMark(TASK_STATUS_SYMBOL.DONE),
  STATUS_CANCELED: statusMark(TASK_STATUS_SYMBOL.CANCELED),
  PRIORITY_NONE: priorityMark(TASK_PRIORITY_SYMBOL.NONE),
  PRIORITY_URGENT: priorityMark(TASK_PRIORITY_SYMBOL.URGENT),
  PRIORITY_HIGH: priorityMark(TASK_PRIORITY_SYMBOL.HIGH),
  PRIORITY_MEDIUM: priorityMark(TASK_PRIORITY_SYMBOL.MEDIUM),
  PRIORITY_LOW: priorityMark(TASK_PRIORITY_SYMBOL.LOW),
  PRIORITY_BARS: priorityMark(TASK_PRIORITY_BARS_SYMBOL),
  BOX: system("square"),
  BOX_TICKED: system("checkmark.square.fill"),
  ROUND_BOX: system("circle"),
  ROUND_BOX_TICKED: system("checkmark.circle.fill"),
  ROUND_BOX_MIXED: system("minus.circle.fill"),
  COLOR_SWATCH: system("circle.fill"),
  CHECK_RUNNING: system("circle.dotted"),
  FACE: system("person.crop.circle"),
  UNASSIGNED: unassignedMark(UNASSIGNED_SYMBOL.RING),
  APP: system("app"),
  APP_ICON_MISSING: system("display"),
  MCP_SERVER: system("server.rack"),
  MCP_TOOL: system("wrench.and.screwdriver"),
  PRODUCT: productMark(PRODUCT_MARK_SYMBOL),
} as const;

export const CALL_GLYPH = {
  SEARCH: lucide(LUCIDE_SYMBOL.SEARCH),
  GLOBE: lucide(LUCIDE_SYMBOL.GLOBE),
  STOP: lucide(LUCIDE_SYMBOL.CIRCLE_STOP),
  ARCHIVE: lucide(LUCIDE_SYMBOL.ARCHIVE),
  UNARCHIVE: lucide(LUCIDE_SYMBOL.ARCHIVE_RESTORE),
  EDIT: lucide(LUCIDE_SYMBOL.PENCIL_LINE),
  WRITE: lucide(LUCIDE_SYMBOL.FILE_PEN),
  ADD_SECTION: lucide(LUCIDE_SYMBOL.FOLDER_PLUS),
  REMOVE_SECTION: lucide(LUCIDE_SYMBOL.FOLDER_MINUS),
  MOVE: lucide(LUCIDE_SYMBOL.FOLDER_INPUT),
  LINK: lucide(LUCIDE_SYMBOL.LINK),
  UNLINK: lucide(LUCIDE_SYMBOL.UNLINK),
  CHECK: lucide(LUCIDE_SYMBOL.CHECK),
  RESOLVED: lucide(LUCIDE_SYMBOL.CIRCLE_CHECK),
  RUN: lucide(LUCIDE_SYMBOL.PLAY),
  WAIT: lucide(LUCIDE_SYMBOL.HOURGLASS),
  SLEEP: lucide(LUCIDE_SYMBOL.TIMER),
  WAKE: lucide(LUCIDE_SYMBOL.ALARM_CLOCK_CHECK),
  WAKE_OFF: lucide(LUCIDE_SYMBOL.ALARM_CLOCK_OFF),
  SUGGEST: lucide(LUCIDE_SYMBOL.CORNER_DOWN_RIGHT),
  MESSAGE: lucide(LUCIDE_SYMBOL.SEND),
  READ: lucide(LUCIDE_SYMBOL.SCROLL_TEXT),
  LIST: lucide(LUCIDE_SYMBOL.LAYOUT_LIST),
  TODOS: lucide(LUCIDE_SYMBOL.LIST_CHECKS),
  NEW_FILE: lucide(LUCIDE_SYMBOL.FILE_PLUS),
  NEW_ISSUE: lucide(LUCIDE_SYMBOL.CIRCLE_PLUS),
  TOOL: lucide(LUCIDE_SYMBOL.WRENCH),
} as const;

const SECTION_GLYPH: Readonly<Record<TaskSectionGlyph, Glyph>> = {
  [TASK_SECTION_GLYPH.FOLDER]: lucide(LUCIDE_SYMBOL.FOLDER),
  [TASK_SECTION_GLYPH.STAR]: lucide(LUCIDE_SYMBOL.STAR),
  [TASK_SECTION_GLYPH.BOOKMARK]: lucide(LUCIDE_SYMBOL.BOOKMARK),
  [TASK_SECTION_GLYPH.FLAG]: lucide(LUCIDE_SYMBOL.FLAG),
  [TASK_SECTION_GLYPH.ROCKET]: lucide(LUCIDE_SYMBOL.ROCKET),
  [TASK_SECTION_GLYPH.ZAP]: lucide(LUCIDE_SYMBOL.ZAP),
  [TASK_SECTION_GLYPH.BUG]: lucide(LUCIDE_SYMBOL.BUG),
  [TASK_SECTION_GLYPH.FLASK]: lucide(LUCIDE_SYMBOL.FLASK_CONICAL),
  [TASK_SECTION_GLYPH.BRIEFCASE]: lucide(LUCIDE_SYMBOL.BRIEFCASE),
  [TASK_SECTION_GLYPH.LAYERS]: lucide(LUCIDE_SYMBOL.LAYERS),
  [TASK_SECTION_GLYPH.HEART]: lucide(LUCIDE_SYMBOL.HEART),
  [TASK_SECTION_GLYPH.CIRCLE]: lucide(LUCIDE_SYMBOL.CIRCLE),
};

export const PERMISSION_MODE_GLYPH = {
  [AGENT_PERMISSION_MODE.ASK]: GLYPH.ASK_FIRST,
  [AGENT_PERMISSION_MODE.AUTO]: GLYPH.AUTO_APPROVE,
  [AGENT_PERMISSION_MODE.FULL_ACCESS]: GLYPH.FULL_ACCESS,
} as const satisfies Record<AgentPermissionMode, Glyph>;

export const WORKING_STYLE_GLYPH = {
  [WORKING_STYLE.CHECK_WITH_ME]: GLYPH.WORKING_STYLE_CHECK_WITH_ME,
  [WORKING_STYLE.BALANCED]: GLYPH.WORKING_STYLE_BALANCED,
  [WORKING_STYLE.AUTONOMOUS]: GLYPH.WORKING_STYLE_AUTONOMOUS,
} as const satisfies Record<WorkingStyle, Glyph>;

export const ALERT_GLYPH = {
  [ALERT_KIND.NOTE]: lucide(LUCIDE_SYMBOL.INFO),
  [ALERT_KIND.TIP]: lucide(LUCIDE_SYMBOL.LIGHTBULB),
  [ALERT_KIND.IMPORTANT]: lucide(LUCIDE_SYMBOL.MESSAGE_SQUARE_WARNING),
  [ALERT_KIND.WARNING]: lucide(LUCIDE_SYMBOL.TRIANGLE_ALERT),
  [ALERT_KIND.CAUTION]: lucide(LUCIDE_SYMBOL.CIRCLE_ALERT),
} as const satisfies Record<AlertKind, Glyph>;

function isSectionGlyph(name: string): name is TaskSectionGlyph {
  return Object.hasOwn(SECTION_GLYPH, name);
}

export function runsOnGlyph(place: {
  readonly cloud: boolean;
  readonly platform?: DevicePlatform | undefined;
}): Glyph {
  if (place.cloud) return GLYPH.CLOUD;

  return place.platform === DEVICE_PLATFORM.LINUX ? GLYPH.HOST : GLYPH.MAC;
}

const EVERY_LUCIDE: ReadonlySet<string> = new Set(EVERY_LUCIDE_SYMBOL);

function iconGlyph(icon: TaskSectionIcon | undefined): Glyph | undefined {
  if (icon === undefined || icon.kind === TASK_SECTION_ICON_KIND.EMOJI) return undefined;

  if (isSectionGlyph(icon.glyph)) return SECTION_GLYPH[icon.glyph];

  return lucideGlyph(icon.glyph);
}

export function sectionGlyph(icon: TaskSectionIcon | undefined): Glyph {
  return iconGlyph(icon) ?? GLYPH.FOLDER;
}

export function runActionGlyph(icon: LooseTaskSectionIcon | undefined): Glyph {
  const known = icon === undefined ? undefined : knownTaskSectionIcon(icon);

  return iconGlyph(known) ?? GLYPH.RUN;
}

export function lucideGlyph(glyph: string): Glyph | undefined {
  const name = glyphKey(glyph);

  // SAFETY: a name the catalog holds a symbol set of is a glyph's name, minted here as `lucide` mints the table's.
  return EVERY_LUCIDE.has(name) ? (name as Glyph) : undefined;
}

export function sectionEmoji(icon: TaskSectionIcon | undefined): string | undefined {
  return icon?.kind === TASK_SECTION_ICON_KIND.EMOJI ? icon.emoji : undefined;
}

const CATALOG_SYMBOLS: ReadonlySet<string> = new Set([
  ...EVERY_LUCIDE_SYMBOL,
  ...Object.values(TASK_STATUS_SYMBOL),
  ...Object.values(UNASSIGNED_SYMBOL),
  ...Object.values(TASK_PRIORITY_SYMBOL),
  TASK_PRIORITY_BARS_SYMBOL,
  PRODUCT_MARK_SYMBOL,
]);

const TILE_LETTER = /^[A-Z0-9]$/u;

export function letterTileGlyph(letter: string): Glyph {
  // SAFETY: the system draws `<letter>.square.fill` for every letter and digit `TILE_LETTER` takes.
  return TILE_LETTER.test(letter)
    ? system(`${letter.toLowerCase()}.square.fill` as SfSymbol)
    : GLYPH.WORKSPACE;
}

export function inCatalog(glyph: Glyph): boolean {
  return CATALOG_SYMBOLS.has(glyph);
}

export function glyphImage(
  glyph: Glyph,
): { readonly assetName: string } | { readonly systemName: SfSymbol } {
  // SAFETY: a glyph the asset catalog doesn't hold was minted by `system` from an SF Symbol's name.
  return inCatalog(glyph) ? { assetName: glyph } : { systemName: glyph as SfSymbol };
}

export function glyphSymbol(glyph: Glyph): SfSymbol {
  // SAFETY: the patched `SymbolView` reads a custom symbol's name as well as an SF Symbol's.
  return glyph as SfSymbol;
}

export function glyphIcon(
  glyph: Glyph,
): { readonly sf: SfSymbol } | { readonly xcasset: string; readonly renderingMode: "template" } {
  // SAFETY: a glyph the asset catalog doesn't hold was minted by `system` from an SF Symbol's name.
  return inCatalog(glyph)
    ? { xcasset: glyph, renderingMode: "template" }
    : { sf: glyph as SfSymbol };
}

export type MarkLook = { readonly symbol: Glyph; readonly tone: StatusTone };

export type MarkLayer = { readonly glyph: Glyph; readonly opacity: number };

export const UNASSIGNED_UNDER: MarkLayer = {
  glyph: unassignedMark(UNASSIGNED_SYMBOL.SEAT),
  opacity: UNASSIGNED_SEAT_OPACITY,
};

export const WRITING_GLYPH = {
  [WRITING_MARK.BOLD]: lucide(LUCIDE_SYMBOL.BOLD),
  [WRITING_MARK.ITALIC]: lucide(LUCIDE_SYMBOL.ITALIC),
  [WRITING_MARK.STRIKE]: lucide(LUCIDE_SYMBOL.STRIKETHROUGH),
  [WRITING_MARK.CODE]: lucide(LUCIDE_SYMBOL.CODE),
  [WRITING_MARK.LINK]: lucide(LUCIDE_SYMBOL.LINK),
  [WRITING_BLOCK.TEXT]: lucide(LUCIDE_SYMBOL.TYPE),
  [WRITING_BLOCK.HEADING_1]: lucide(LUCIDE_SYMBOL.HEADING_1),
  [WRITING_BLOCK.HEADING_2]: lucide(LUCIDE_SYMBOL.HEADING_2),
  [WRITING_BLOCK.HEADING_3]: lucide(LUCIDE_SYMBOL.HEADING_3),
  [WRITING_BLOCK.BULLETED_LIST]: lucide(LUCIDE_SYMBOL.LIST),
  [WRITING_BLOCK.NUMBERED_LIST]: lucide(LUCIDE_SYMBOL.LIST_ORDERED),
  [WRITING_BLOCK.TODO_LIST]: lucide(LUCIDE_SYMBOL.LIST_CHECKS),
  [WRITING_BLOCK.QUOTE]: lucide(LUCIDE_SYMBOL.TEXT_QUOTE),
  [WRITING_BLOCK.CODE_BLOCK]: lucide(LUCIDE_SYMBOL.SQUARE_CODE),
  [WRITING_INSERT.DIVIDER]: lucide(LUCIDE_SYMBOL.MINUS),
} as const satisfies Record<WritingAction, Glyph>;
