#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BRAND, FILE_ICON, FILE_TYPE_INK, IDENTITY, MANAGER_FACE } from "./brand-palette.mjs";
import { everyLucideName, lucideAssetName } from "./every-lucide-symbol.mjs";
import { fileTypeIconArt, fileTypeRules } from "./file-type-icons.mjs";
import { GEIST } from "./geist.mjs";
import { MARK } from "./keel-mark.mjs";
import { markTemplate, symbolTemplate } from "./lucide-symbols.mjs";
import {
  FONT,
  ICON,
  IOS_LINE_HEIGHT,
  IOS_TEXT_SIZE,
  PLATFORM,
  RADIUS,
  SPACE,
  WEIGHT,
} from "./scale-tokens.mjs";
import {
  TASK_MARK_BOX,
  TASK_MARK_ELEMENT,
  TASK_MARK_LAYER,
  TASK_MARK_LINE_WIDTH,
  TASK_MARK_ROLE,
  TASK_PRIORITY_MARK,
  TASK_PRIORITY_UNLIT_OPACITY,
  TASK_STATUS_MARK,
  UNASSIGNED_MARK,
  UNASSIGNED_MARK_BOX,
  UNASSIGNED_MARK_LINE_WIDTH,
  UNASSIGNED_RING_PATH_LENGTH,
  UNASSIGNED_SEAT_OPACITY,
} from "./task-status-marks.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SURFACE = join(HERE, "..", "src", "generated");
const UI_TOKENS = join(HERE, "..", "..", "ui", "src", "tokens");
const UI_NATIVE_TOKENS = join(HERE, "..", "..", "ui-native", "src", "tokens");
const UI_MANIFEST = join(HERE, "..", "..", "ui", "package.json");

const SPRING = [
  0, 0.0285, 0.0993, 0.1943, 0.3005, 0.4083, 0.5115, 0.6061, 0.69, 0.7623, 0.8229, 0.8727, 0.9125,
  0.9437, 0.9674, 0.9848, 0.9972, 1.0056, 1.0109, 1.0138, 1.015, 1.015, 1.0142, 1.0129, 1.0114,
  1.0098, 1,
];

const SPRING_FAST = [
  0, 0.0288, 0.1002, 0.1961, 0.3029, 0.4113, 0.5149, 0.6097, 0.6935, 0.7656, 0.826, 0.8755, 0.9149,
  0.9457, 0.969, 0.9861, 0.9982, 1.0063, 1.0113, 1.014, 1.0151, 1.015, 1.0141, 1.0127, 1.0112,
  1.0095, 1,
];

const MOTION_DURATION_MS = {
  FAST: 280,
  SPRING: 460,
  EXIT: 90,
  QUICK: 140,
  HOVER: 70,
  PANE: 240,
  ROLL: 900,
  SHOWCASE: 1000,
};

const MOTION_DELAY_MS = {
  HINT: 500,
  LATE: 1000,
  CONFIRM: 1200,
  FLASH: 800,
  SETTLE: 180,
};

const MOTION_EXIT = "cubic-bezier(0.4, 0, 0.6, 1)";

const MOTION_PANE = "cubic-bezier(0.2, 0, 0, 1)";

const MOTION_ROLL = "cubic-bezier(0.22, 1, 0.36, 1)";

const NATIVE_ROLES = [
  "ACCENT",
  "ON_ACCENT",
  "ACCENT_TEXT",
  "GROUND",
  "SURFACE",
  "OVERLAY",
  "CHIP_HOVER",
  "SIDEBAR",
  "SIDEBAR_INK",
  "WELL",
  "CHIP_EDGE",
  "CHIP",
  "CHIP_EDGE_STRONG",
  "FILL_STRONG",
  "ACTION_FILL",
  "DANGER_FILL",
  "TEXT",
  "TEXT_BODY",
  "TEXT_MUTED",
  "DANGER",
  "DANGER_TEXT",
  "ATTENTION",
  "ATTENTION_FILL",
  "SELECTION_FILL",
  "WORKING",
  "STARTING",
  "COMPLETE",
  "MERGED",
  "AVATAR_TILE",
  "AVATAR_INK",
];

const MARK_PATHS = {
  CLAUDE:
    "M18.7657 62.4437L37.1822 52.1167L37.4857 51.2122L37.1822 50.7085H36.2715L33.1852 50.5208L22.6615 50.2391L13.5545 49.8636L4.70044 49.3942L2.47428 48.9248L0.399902 46.1553L0.602281 44.794L2.47428 43.5266L5.15579 43.7613L11.0754 44.1837L19.98 44.794L26.4055 45.1695L35.9679 46.1553H37.4857L37.6881 45.545L37.1822 45.1695L36.7774 44.794L27.5692 38.5508L17.6021 31.9791L12.3908 28.1769L9.60812 26.2524L8.19147 24.4686L7.58433 20.5256L10.1141 17.7091L13.5545 17.9438L14.4146 18.1785L17.9056 20.8542L25.343 26.6279L35.0572 33.7629L36.4739 34.9364L37.0443 34.5514L37.1316 34.2792L36.4739 33.1996L31.212 23.6706L25.596 13.9539L23.0663 9.91695L22.4086 7.52296C22.1538 6.51831 22.0038 5.68714 22.0038 4.65957L24.8877 0.716544L26.5067 0.200195L30.4025 0.716544L32.0215 2.12477L34.4501 7.66379L38.3458 16.3478L44.4172 28.1769L46.188 31.6975L47.1493 34.9364L47.5035 35.9222H48.1106V35.3589L48.6166 28.6933L49.5273 20.5256L50.438 10.0108L50.7415 7.05356L52.2088 3.48605L55.1433 1.56148L57.42 2.64112L59.292 5.31674L59.039 7.05356L57.926 14.2824L55.7504 25.5952L54.3337 33.1996H55.1433L56.1046 32.2138L59.9497 27.1442L66.3752 19.0704L69.2085 15.8784L72.5478 12.3579L74.6728 10.668H78.7203L81.6548 15.0804L80.3394 19.6337L76.1906 24.8911L72.7502 29.3504L67.8172 35.9595L64.7562 41.2734L65.0307 41.7118L65.7681 41.6489L76.8989 39.255L82.9197 38.1753L90.1041 36.9549L93.3422 38.457L93.6963 40.006L92.4315 43.151L84.7411 45.0287L75.7353 46.8594L62.3244 50.0164L62.1759 50.1358L62.3512 50.3958L68.399 50.9432L70.9794 51.084H77.3037L89.0922 51.9759L92.1785 53.9944L93.9999 56.4822L93.6963 58.4068L88.9404 60.8008L82.5655 59.2987L67.6401 55.7312L62.5301 54.4638H61.8217V54.8862L66.0717 59.064L73.9139 66.1051L83.6786 75.2116L84.1845 77.4648L82.9197 79.2485L81.6042 79.0608L73.0032 72.5829L69.6639 69.6726L62.1759 63.3356H61.67V63.9928L63.3902 66.5276L72.5478 80.2812L73.0032 84.5059L72.3454 85.8672L69.9675 86.7121L67.3871 86.2427L61.9735 78.6852L56.4587 70.2359L52.0064 62.6315L51.4687 62.971L48.8189 91.2654L47.6047 92.7206L44.7714 93.8002L42.3934 92.0164L41.1286 89.1061L42.3934 83.3324L43.9113 75.8219L45.1255 69.8604L46.2386 62.4437L46.9184 59.9661L46.8583 59.8003L46.3153 59.8916L40.7238 67.5603L32.2239 79.0608L25.4948 86.2427L23.8758 86.8999L21.0931 85.4447L21.3461 82.863L22.9145 80.5629L32.2239 68.7338L37.8399 61.3641L41.4594 57.1337L41.4242 56.5218L41.2244 56.5048L16.489 72.6299L12.0873 73.1932L10.1647 71.4094L10.4176 68.4991L11.3283 67.5603L18.7657 62.4437Z",
  GROK: "M13.374 20.5407L24.4555 12.3506C24.9988 11.9491 25.7753 12.1057 26.0342 12.7294C27.3966 16.0185 26.7879 19.9712 24.0772 22.6851C21.3666 25.3989 17.595 25.9941 14.1477 24.6386L10.3818 26.3843C15.7832 30.0806 22.3422 29.1665 26.4409 25.0601C29.692 21.8051 30.6989 17.3683 29.7574 13.3673L29.7659 13.3758C28.4006 7.49809 30.1016 5.14871 33.5859 0.344576C33.6683 0.230667 33.7508 0.116757 33.8333 0L29.2482 4.59055V4.57631L13.3712 20.5436M11.0867 22.5312C7.20979 18.8234 7.87821 13.0852 11.1862 9.77618C13.6323 7.3271 17.64 6.32755 21.1385 7.79698L24.8959 6.05986C24.219 5.57005 23.3514 5.04322 22.3559 4.67301C17.8562 2.81914 12.469 3.7418 8.81115 7.40114C5.29271 10.9238 4.18626 16.3402 6.08628 20.9621C7.5056 24.4164 5.17893 26.8597 2.8352 29.3259C2.00465 30.2001 1.17126 31.0744 0.5 31.9999L11.0838 22.534",
  GEMINI:
    "M183.65,95.66c-12.07,0-23.22-2.29-33.83-6.79-10.62-4.65-19.98-11-27.83-18.85-7.85-7.85-14.19-17.22-18.85-27.83-4.51-10.61-6.79-21.77-6.79-33.84,0-.19-.15-.35-.35-.35s-.35.16-.35.35c0,12.07-2.36,23.22-7.01,33.84-4.51,10.62-10.78,19.98-18.63,27.83-7.85,7.85-17.22,14.19-27.83,18.85-10.61,4.51-21.77,6.79-33.84,6.79-.19,0-.35.16-.35.35s.16.35.35.35c12.07,0,23.22,2.36,33.84,7.01,10.62,4.51,19.98,10.78,27.83,18.63,7.85,7.85,14.12,17.22,18.63,27.84,4.65,10.61,7.01,21.76,7.01,33.83,0,.19.16.35.35.35s.35-.15.35-.35c0-12.07,2.28-23.22,6.79-33.83,4.65-10.62,10.99-19.98,18.85-27.84,7.85-7.85,17.21-14.12,27.83-18.63,10.61-4.65,21.76-7.01,33.83-7.01.19,0,.35-.15.35-.35s-.16-.35-.35-.35Z",
  OPENAI:
    "M872.176 325.027V299.869C872.176 297.751 872.971 296.161 874.825 295.102L925.406 265.974C932.29 262.002 940.5 260.148 948.973 260.148C980.75 260.148 1000.88 284.777 1000.88 310.992C1000.88 312.845 1000.88 314.963 1000.61 317.083L948.178 286.364C945.001 284.512 941.822 284.512 938.645 286.364L872.176 325.027ZM990.283 423.008V362.894C990.283 359.185 988.694 356.538 985.516 354.684L919.048 316.023L940.763 303.575C942.617 302.517 944.206 302.517 946.058 303.575L996.639 332.705C1011.2 341.179 1021 359.185 1021 376.662C1021 396.788 1009.09 415.325 990.283 423.005V423.008ZM856.553 370.045L834.838 357.334C832.986 356.277 832.19 354.688 832.19 352.568V294.311C832.19 265.975 853.905 244.525 883.301 244.525C894.423 244.525 904.748 248.234 913.49 254.853L861.321 285.042C858.146 286.896 856.555 289.544 856.555 293.252V370.048L856.553 370.045ZM903.292 397.055L872.176 379.578V342.506L903.292 325.029L934.407 342.506V379.578L903.292 397.055ZM923.286 477.561C912.163 477.561 901.837 473.852 893.097 467.233L945.264 437.042C948.441 435.19 950.03 432.541 950.03 428.832V352.037L972.011 364.748C973.865 365.805 974.66 367.395 974.66 369.515V427.772C974.66 456.107 952.679 477.558 923.286 477.558V477.561ZM860.525 418.507L809.944 389.377C795.378 380.903 785.582 362.897 785.582 345.42C785.582 325.029 797.763 306.757 816.563 299.077V359.454C816.563 363.163 818.154 365.81 821.33 367.664L887.535 406.06L865.82 418.507C863.967 419.565 862.377 419.565 860.525 418.507ZM857.614 461.936C827.689 461.936 805.71 439.426 805.71 411.621C805.71 409.503 805.976 407.385 806.238 405.265L858.405 435.456C861.582 437.308 864.763 437.308 867.938 435.456L934.407 397.058V422.215C934.407 424.335 933.612 425.924 931.758 426.982L881.179 456.112C874.293 460.084 866.083 461.936 857.611 461.936H857.614ZM923.286 493.447C955.329 493.447 982.073 470.674 988.167 440.485C1017.83 432.804 1036.89 404.999 1036.89 376.665C1036.89 358.128 1028.95 340.122 1014.65 327.145C1015.97 321.584 1016.77 316.023 1016.77 310.463C1016.77 272.596 986.048 244.259 950.562 244.259C943.413 244.259 936.528 245.316 929.644 247.702C917.725 236.049 901.307 228.635 883.301 228.635C851.258 228.635 824.513 251.408 818.42 281.597C788.761 289.278 769.694 317.083 769.694 345.417C769.694 363.955 777.638 381.961 791.938 394.937C790.613 400.498 789.819 406.06 789.819 411.62C789.819 449.487 820.538 477.824 856.024 477.824C863.172 477.824 870.058 476.766 876.943 474.38C888.859 486.033 905.278 493.447 923.286 493.447Z",
  GITHUB:
    "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z",
};

const GOOGLE_MARK_LAYERS = [
  {
    fill: "#4285F4",
    path: "M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z",
  },
  {
    fill: "#34A853",
    path: "M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z",
  },
  {
    fill: "#FBBC05",
    path: "M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z",
  },
  {
    fill: "#EA4335",
    path: "M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z",
  },
];

const LUCIDE_SYMBOLS = {
  ALARM_CLOCK_CHECK: "alarm-clock-check",
  ALARM_CLOCK_OFF: "alarm-clock-off",
  APP_WINDOW: "app-window",
  APP_WINDOW_MAC: "app-window-mac",
  ARCHIVE: "archive",
  ARCHIVE_RESTORE: "archive-restore",
  ARROW_DOWN: "arrow-down",
  ARROW_UP: "arrow-up",
  AUDIO_LINES: "audio-lines",
  BELL: "bell",
  BOLD: "bold",
  BOOKMARK: "bookmark",
  BOOK_OPEN: "book-open",
  BRIEFCASE: "briefcase",
  BUG: "bug",
  BUILDING_COMPLEX: "building-complex",
  CALENDAR: "calendar",
  CALENDAR_CHECK: "calendar-check",
  CALENDAR_CLOCK: "calendar-clock",
  CALENDAR_COG: "calendar-cog",
  CALENDAR_PLUS: "calendar-plus",
  CALENDAR_X: "calendar-x",
  CHECK: "check",
  CHECK_CHECK: "check-check",
  CHEVRON_DOWN: "chevron-down",
  CHEVRON_RIGHT: "chevron-right",
  CHEVRON_UP: "chevron-up",
  CIRCLE: "circle",
  CIRCLE_ALERT: "circle-alert",
  CIRCLE_ARROW_UP: "circle-arrow-up",
  CIRCLE_CHECK: "circle-check",
  CIRCLE_DASHED: "circle-dashed",
  CIRCLE_DOT: "circle-dot",
  CIRCLE_PLUS: "circle-plus",
  CIRCLE_QUESTION_MARK: "circle-question-mark",
  CIRCLE_SLASH: "circle-slash",
  CIRCLE_STOP: "circle-stop",
  CLOCK: "clock",
  CLOUD: "cloud",
  CLOUD_COG: "cloud-cog",
  CODE: "code",
  COPY: "copy",
  CORNER_DOWN_RIGHT: "corner-down-right",
  CORNER_LEFT_UP: "corner-left-up",
  CPU: "cpu",
  CROWN: "crown",
  DOWNLOAD: "download",
  ELLIPSIS: "ellipsis",
  EXTERNAL_LINK: "external-link",
  EYE: "eye",
  EYE_OFF: "eye-off",
  FACE_SLIGHTLY_SMILING_PLUS: "face-slightly-smiling-plus",
  FILE: "file",
  FILE_DIFF: "file-diff",
  FILE_PEN: "file-pen",
  FILE_PLUS: "file-plus",
  FILE_TEXT: "file-text",
  FLAG: "flag",
  FLASK_CONICAL: "flask-conical",
  FOLDER: "folder",
  FOLDER_GIT: "folder-git",
  FOLDER_INPUT: "folder-input",
  FOLDER_MINUS: "folder-minus",
  FOLDER_PLUS: "folder-plus",
  FOLDER_X: "folder-x",
  GIT_BRANCH: "git-branch",
  GIT_MERGE: "git-merge",
  GIT_PULL_REQUEST: "git-pull-request",
  GIT_PULL_REQUEST_CLOSED: "git-pull-request-closed",
  GIT_PULL_REQUEST_DRAFT: "git-pull-request-draft",
  GLOBE: "globe",
  HAND: "hand",
  HEADING: "heading",
  HEADING_1: "heading-1",
  HEADING_2: "heading-2",
  HEADING_3: "heading-3",
  HEART: "heart",
  HOURGLASS: "hourglass",
  HOUSE: "house",
  IMAGE: "image",
  INBOX: "inbox",
  INFO: "info",
  ITALIC: "italic",
  LAPTOP: "laptop",
  LAYERS: "layers",
  LAYOUT_LIST: "layout-list",
  LIGHTBULB: "lightbulb",
  LINK: "link",
  LIST: "list",
  LIST_CHECKS: "list-checks",
  LIST_END: "list-end",
  LIST_INDENT_DECREASE: "list-indent-decrease",
  LIST_INDENT_INCREASE: "list-indent-increase",
  LIST_ORDERED: "list-ordered",
  LIST_TODO: "list-todo",
  LIST_TREE: "list-tree",
  LOG_OUT: "log-out",
  MAIL: "mail",
  MAIL_OPEN: "mail-open",
  MAXIMIZE_2: "maximize-2",
  MESSAGES_SQUARE: "messages-square",
  MESSAGE_SQUARE: "message-square",
  MESSAGE_SQUARE_PLUS: "message-square-plus",
  MESSAGE_SQUARE_WARNING: "message-square-warning",
  MIC: "mic",
  MIC_OFF: "mic-off",
  MINUS: "minus",
  MOUSE_POINTER_CLICK: "mouse-pointer-click",
  NETWORK: "network",
  OCTAGON_MINUS: "octagon-minus",
  ORBIT: "orbit",
  PANEL_LEFT: "panel-left",
  PAUSE: "pause",
  PAPERCLIP: "paperclip",
  PENCIL: "pencil",
  PENCIL_LINE: "pencil-line",
  PEN_LINE: "pen-line",
  PHONE_OFF: "phone-off",
  PIN: "pin",
  PIN_OFF: "pin-off",
  PLAY: "play",
  PLUG: "plug",
  PLUS: "plus",
  ROCKET: "rocket",
  ROTATE_CCW: "rotate-ccw",
  ROTATE_CCW_CLOCK: "rotate-ccw-clock",
  ROTATE_CW: "rotate-cw",
  SCROLL_TEXT: "scroll-text",
  SEARCH: "search",
  SEARCH_X: "search-x",
  SEND: "send",
  SERVER: "server",
  SETTINGS: "settings",
  SHIELD_ALERT: "shield-alert",
  SHIELD_ELLIPSIS: "shield-ellipsis",
  SHIELD_USER: "shield-user",
  SLIDERS_HORIZONTAL: "sliders-horizontal",
  SPLIT: "split",
  SQUARE_CHECK: "square-check",
  SQUARE_CODE: "square-code",
  SQUARE_PEN: "square-pen",
  STAR: "star",
  STRIKETHROUGH: "strikethrough",
  SUNRISE: "sunrise",
  TERMINAL: "terminal",
  TEXT_QUOTE: "text-quote",
  TIMER: "timer",
  TRASH: "trash",
  TRIANGLE_ALERT: "triangle-alert",
  TYPE: "type",
  UNDO_2: "undo-2",
  UNLINK: "unlink",
  USER: "user",
  USERS: "users",
  USER_PLUS: "user-plus",
  VOLUME_2: "volume-2",
  VOLUME_OFF: "volume-off",
  WIFI_OFF: "wifi-off",
  WRENCH: "wrench",
  X: "x",
  ZAP: "zap",
};

const lucideFrom = createRequire(UI_MANIFEST);

const assetName = lucideAssetName;

const lucideSymbols = await Promise.all(
  Object.entries(LUCIDE_SYMBOLS).map(async ([key, icon]) => {
    const module = lucideFrom.resolve(`lucide-react/dist/esm/icons/${icon}.mjs`);
    const { __iconData } = await import(pathToFileURL(module).href);

    if (__iconData === undefined)
      throw new Error(
        `generate-surface-shared: "${icon}" is an alias of a Lucide icon; name the icon it re-exports`,
      );

    return { key, name: assetName(icon), svg: symbolTemplate(__iconData.node) };
  }),
);

const taskStatusSymbols = Object.entries(TASK_STATUS_MARK).map(([key, parts]) => ({
  key,
  name: `TaskStatus${assetName(key.toLowerCase().replaceAll("_", "-"))}`,
  svg: markTemplate(parts, {
    box: TASK_MARK_BOX,
    lineWidth: TASK_MARK_LINE_WIDTH,
    roles: TASK_MARK_ROLE,
    elements: TASK_MARK_ELEMENT,
  }),
}));

const KEEL_GLYPH_INSET = 10;
const KEEL_GLYPH_BOX = 100 + KEEL_GLYPH_INSET * 2;

const insetKeel = (path) =>
  path.replaceAll(
    /M(-?[\d.]+),(-?[\d.]+)/gu,
    (_, x, y) => `M${Number(x) + KEEL_GLYPH_INSET},${Number(y) + KEEL_GLYPH_INSET}`,
  );

const productMarkSymbol = {
  name: "ProductMark",
  svg: markTemplate(
    [{ role: TASK_MARK_ROLE.FILL, element: TASK_MARK_ELEMENT.PATH, d: insetKeel(MARK.SMALL_PATH) }],
    {
      box: KEEL_GLYPH_BOX,
      lineWidth: TASK_MARK_LINE_WIDTH,
      roles: TASK_MARK_ROLE,
      elements: TASK_MARK_ELEMENT,
    },
  ),
};

const priorityTemplate = (parts) =>
  markTemplate(parts, {
    box: TASK_MARK_BOX,
    lineWidth: TASK_MARK_LINE_WIDTH,
    roles: TASK_MARK_ROLE,
    elements: TASK_MARK_ELEMENT,
  });

const taskPrioritySymbols = Object.entries(TASK_PRIORITY_MARK).map(([key, parts]) => ({
  key,
  name: `TaskPriority${assetName(key.toLowerCase())}`,
  svg: priorityTemplate(parts.filter(({ layer }) => layer !== TASK_MARK_LAYER.UNLIT)),
}));

const taskPriorityBars = {
  name: "TaskPriorityBars",
  svg: priorityTemplate(TASK_PRIORITY_MARK.HIGH),
};

const unassignedPart = ({ dash, ...part }) =>
  dash === undefined
    ? part
    : {
        ...part,
        dash: dash.map((length) => (length * 2 * Math.PI * part.r) / UNASSIGNED_RING_PATH_LENGTH),
      };

const unassignedTemplate = (parts) =>
  markTemplate(parts.map(unassignedPart), {
    box: UNASSIGNED_MARK_BOX,
    lineWidth: UNASSIGNED_MARK_LINE_WIDTH,
    roles: TASK_MARK_ROLE,
    elements: TASK_MARK_ELEMENT,
  });

const unassignedSymbols = [
  { key: "RING", name: "UnassignedRing", svg: unassignedTemplate(UNASSIGNED_MARK.RING) },
  { key: "SEAT", name: "UnassignedSeat", svg: unassignedTemplate(UNASSIGNED_MARK.SEAT) },
];

const CHECK_ONLY = process.argv.includes("--check");
const written = [];
const stale = [];

function put(path, content) {
  if (CHECK_ONLY) {
    const current = existsSync(path) ? readFileSync(path, "utf8") : undefined;

    if (current !== content) stale.push(path);

    return;
  }

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function linearCss(samples) {
  return `linear(\n    ${samples.join(",\n    ")}\n  )`;
}

function ms(value) {
  return `${value}ms`;
}

function uiMotionTokensCss() {
  return `/* Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
   the tables in that script and re-run it.

   The motion every surface reads: brand's springs, durations, and
   delays under @repo/ui's names, so every app that imports
   @repo/ui/tokens.css moves them alike. motion.css answers reduced motion. */

:root {
  --ui-spring: ${linearCss(SPRING)};
  --ui-spring-fast: ${linearCss(SPRING_FAST)};
  --ui-duration-hover: ${ms(MOTION_DURATION_MS.HOVER)};
  --ui-duration-exit: ${ms(MOTION_DURATION_MS.EXIT)};
  --ui-duration-quick: ${ms(MOTION_DURATION_MS.QUICK)};
  --ui-duration-pane: ${ms(MOTION_DURATION_MS.PANE)};
  --ui-duration-fast: ${ms(MOTION_DURATION_MS.FAST)};
  --ui-duration-shape: ${ms(MOTION_DURATION_MS.SPRING)};
  --ui-duration-roll: ${ms(MOTION_DURATION_MS.ROLL)};
  --ui-duration-showcase: ${ms(MOTION_DURATION_MS.SHOWCASE)};
  --ui-motion-exit: ${MOTION_EXIT};
  --ui-motion-pane: ${MOTION_PANE};
  --ui-motion-roll: ${MOTION_ROLL};
  --ui-hint-delay: ${ms(MOTION_DELAY_MS.HINT)};
  --ui-late-delay: ${ms(MOTION_DELAY_MS.LATE)};
  --ui-confirm-delay: ${ms(MOTION_DELAY_MS.CONFIRM)};
  --ui-flash-delay: ${ms(MOTION_DELAY_MS.FLASH)};
  --ui-settle-delay: ${ms(MOTION_DELAY_MS.SETTLE)};
}
`;
}

function tsRecord(entries, indent = "  ") {
  return entries.map(([key, value]) => `${indent}${key}: ${value},`).join("\n");
}

function motionTokensTs() {
  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in that script and re-run it.
//
// Millisecond mirrors of the CSS duration tokens in motion-tokens.css, from the
// same table. A main-process constant that waits on a CSS total names these
// rather than restating the numbers.

export const MOTION_DURATION_MS = {
${tsRecord(Object.entries(MOTION_DURATION_MS).map(([key, value]) => [key, value]))}
} as const;

export const MOTION_DELAY_MS = {
${tsRecord(Object.entries(MOTION_DELAY_MS).map(([key, value]) => [key, value]))}
} as const;
`;
}

function tsStringConst(name, value) {
  const single = `export const ${name} = "${value}";`;

  return single.length <= 100 ? single : `export const ${name} =\n  "${value}";`;
}

function providerMarkPathsTs() {
  const pathConsts = Object.entries(MARK_PATHS)
    .map(([name, path]) => tsStringConst(`${name}_PATH`, path))
    .join("\n\n");

  const google = GOOGLE_MARK_LAYERS.map(
    (layer) => `  {\n    fill: "${layer.fill}",\n    path: "${layer.path}",\n  },`,
  ).join("\n");

  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in that script and re-run it.
//
// SVG path data for the marks a sign-in or an agent's harness names itself by.
// The React that traces them stays in each app.

${pathConsts}

// The boxes Claude's spark and OpenAI's blossom stand in. The blossom stands
// where OpenAI's own file drew it, so its box frames it there, made square.
export const CLAUDE_VIEW_BOX = "0 0 94 94";

export const OPENAI_VIEW_BOX = "769.69 227.44 267.2 267.2";

// Grok's mark stands on its own file's 34 by 32 canvas, made square.
export const GROK_VIEW_BOX = "0 -1 34 34";

// Gemini's spark stands on Google's 192-unit product icon canvas, filled with
// the linear gradient that icon draws it in, its line and stops verbatim.
export const GEMINI_VIEW_BOX = "0 0 192 192";

export const GEMINI_GRADIENT = {
  x1: "63.88",
  y1: "262.92",
  x2: "143.5",
  y2: "330.05",
  transform: "translate(0 386) scale(1 -1)",
  stops: [
    { offset: "0", color: "#217bfe" },
    { offset: ".27", color: "#078efb" },
    { offset: ".78", color: "#a190ff" },
    { offset: "1", color: "#bd99fe" },
  ],
} as const;

// Google's "G" sign-in mark, drawn as filled layers in an 18×18 box.
export const GOOGLE_MARK_LAYERS: readonly { fill: string; path: string }[] = [
${google}
];
`;
}

function lucideSymbolsTs() {
  const templates = lucideSymbols
    .map(({ name, svg }) => `  {\n    name: "${name}",\n    svg: '${svg}',\n  },`)
    .join("\n");

  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in that script and re-run it.
//
// Lucide's glyphs as SF Symbols custom symbol templates, their strokes
// outlined in three weights iOS interpolates (scripts/lucide-symbols.mjs),
// which the iOS app's config writes into its asset catalog as symbol sets.

export const LUCIDE_SYMBOL_TEMPLATES: readonly { name: string; svg: string }[] = [
${templates}
];
`;
}

function nativeLucideSymbolsTs() {
  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in that script and re-run it.
//
// The names the iOS app's asset catalog holds Lucide's glyphs under, as
// symbol sets the app's config writes from @repo/brand's templates.

export const LUCIDE_SYMBOL = {
${tsRecord(lucideSymbols.map(({ key, name }) => [key, `"${name}"`]))}
} as const;
`;
}

const everyLucide = await everyLucideName();

function nativeEveryLucideTs() {
  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in that script and re-run it.
//
// Every Lucide glyph's name, as the iOS app's asset catalog holds a symbol
// set of each, which its config outlines at prebuild (every-lucide-symbol.mjs),
// so a section may wear any glyph the panel's picker offers.

export const EVERY_LUCIDE_SYMBOL: readonly string[] = [
${everyLucide.map((name) => `  "${name}",`).join("\n")}
];
`;
}

function tsMarkPart(part, indent) {
  const properties = Object.entries(part).map(
    ([key, item]) =>
      `${indent}  ${key}: ${Array.isArray(item) ? `[${item.join(", ")}]` : JSON.stringify(item)},`,
  );

  return `{\n${properties.join("\n")}\n${indent}}`;
}

function tsMarks(table) {
  const marks = Object.entries(table).map(
    ([key, parts]) =>
      `  ${key}: [\n${parts.map((part) => `    ${tsMarkPart(part, "    ")},`).join("\n")}\n  ],`,
  );

  return `{\n${marks.join("\n")}\n}`;
}

const tsNames = (table) =>
  `{\n${tsRecord(Object.entries(table).map(([key, name]) => [key, JSON.stringify(name)]))}\n}`;

function taskStatusMarksTs() {
  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in task-status-marks.mjs and re-run it.
//
// A task's status and priority as their marks draw them: each part an SVG
// element on a ${TASK_MARK_BOX}-unit square, a line stroked ${TASK_MARK_LINE_WIDTH} wide, a fill, or a
// cut, the stroke drawn in the ground's ink over a fill; a priority's bar is
// lit or unlit, the unlit drawn at ${TASK_PRIORITY_UNLIT_OPACITY} of the lit. @repo/ui draws
// them as SVG, and the iOS app as the custom symbols task-status-symbols.ts holds.

export const TASK_MARK_ROLE = ${tsNames(TASK_MARK_ROLE)} as const;

export const TASK_MARK_ELEMENT = ${tsNames(TASK_MARK_ELEMENT)} as const;

export const TASK_MARK_LAYER = ${tsNames(TASK_MARK_LAYER)} as const;

export const TASK_PRIORITY_UNLIT_OPACITY = ${TASK_PRIORITY_UNLIT_OPACITY};

export const TASK_STATUS_MARK = ${tsMarks(TASK_STATUS_MARK)} as const;

export const TASK_PRIORITY_MARK = ${tsMarks(TASK_PRIORITY_MARK)} as const;

// No one's mark: a ring of dashes measured along a path counted
// ${UNASSIGNED_RING_PATH_LENGTH} long, stroked ${UNASSIGNED_MARK_LINE_WIDTH} wide on a ${UNASSIGNED_MARK_BOX}-unit square, and a seat
// drawn at ${UNASSIGNED_SEAT_OPACITY} of it.

export const UNASSIGNED_MARK_BOX = ${UNASSIGNED_MARK_BOX};

export const UNASSIGNED_MARK_LINE_WIDTH = ${UNASSIGNED_MARK_LINE_WIDTH};

export const UNASSIGNED_RING_PATH_LENGTH = ${UNASSIGNED_RING_PATH_LENGTH};

export const UNASSIGNED_SEAT_OPACITY = ${UNASSIGNED_SEAT_OPACITY};

export const UNASSIGNED_MARK = ${tsMarks(UNASSIGNED_MARK)} as const;
`;
}

const tsTemplates = (symbols) =>
  symbols.map(({ name, svg }) => `  {\n    name: "${name}",\n    svg: '${svg}',\n  },`).join("\n");

function taskStatusSymbolsTs() {
  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in task-status-marks.mjs and re-run it.
//
// A task's status and priority marks as SF Symbols custom symbol templates,
// each one outline whose cuts are holes, a priority's lit bars apart from
// every bar it can light, in three weights iOS interpolates (scripts/lucide-symbols.mjs),
// which the iOS app's config writes into its asset catalog as symbol sets.

export const TASK_STATUS_SYMBOL_TEMPLATES: readonly { name: string; svg: string }[] = [
${tsTemplates([...taskStatusSymbols, ...unassignedSymbols])}
];

export const TASK_PRIORITY_SYMBOL_TEMPLATES: readonly { name: string; svg: string }[] = [
${tsTemplates([...taskPrioritySymbols, taskPriorityBars])}
];
`;
}

function nativeTaskStatusSymbolsTs() {
  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in task-status-marks.mjs and re-run it.
//
// The names the iOS app's asset catalog holds a task's status and priority
// marks under, as symbol sets the app's config writes from @repo/brand's
// templates, the bars a priority's lit ones stand on, and how strongly those
// unlit bars are drawn.

export const TASK_STATUS_SYMBOL = {
${tsRecord(taskStatusSymbols.map(({ key, name }) => [key, `"${name}"`]))}
} as const;

export const TASK_PRIORITY_SYMBOL = {
${tsRecord(taskPrioritySymbols.map(({ key, name }) => [key, `"${name}"`]))}
} as const;

export const TASK_PRIORITY_BARS_SYMBOL = "${taskPriorityBars.name}";

export const TASK_PRIORITY_UNLIT_OPACITY = ${TASK_PRIORITY_UNLIT_OPACITY};

export const UNASSIGNED_SYMBOL = {
${tsRecord(unassignedSymbols.map(({ key, name }) => [key, `"${name}"`]))}
} as const;

export const UNASSIGNED_SEAT_OPACITY = ${UNASSIGNED_SEAT_OPACITY};
`;
}

function productMarkSymbolTs() {
  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the mark in keel-mark.mjs and re-run it.
//
// The product's mark, the Keel, as an SF Symbols custom symbol template,
// seated as a line glyph, which the iOS app's config writes into its asset
// catalog as a symbol set.

export const PRODUCT_MARK_SYMBOL_TEMPLATE = {
  name: "${productMarkSymbol.name}",
  svg: '${productMarkSymbol.svg}',
} as const;
`;
}

function nativeProductMarkSymbolTs() {
  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the mark in keel-mark.mjs and re-run it.
//
// The name the iOS app's asset catalog holds the product's mark under, as a
// symbol set the app's config writes from @repo/brand's template.

export const PRODUCT_MARK_SYMBOL = "${productMarkSymbol.name}";
`;
}

const roleName = (key) => `--ui-color-${key.toLowerCase().replaceAll("_", "-")}`;

function uiBrandCss() {
  const keys = Object.keys(BRAND.LIGHT);

  const pair = (key) =>
    BRAND.LIGHT[key] === BRAND.DARK[key]
      ? BRAND.LIGHT[key]
      : `light-dark(${BRAND.LIGHT[key]}, ${BRAND.DARK[key]})`;

  const block = (value) => keys.map((key) => `  ${roleName(key)}: ${value(key)};`).join("\n");

  return `/* Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
   the tables in that script and re-run it.

   The brand's colors on @repo/ui's roles, both profiles, both themes. The
   roles no brand changes are palettes.css's. */

[data-ui-profile="desktop"] {
${block(pair)}
}

[data-ui-profile="web"],
[data-ui-profile="web"][data-ui-theme="light"] {
${block((key) => BRAND.LIGHT[key])}
}

[data-ui-profile="web"][data-ui-theme="dark"] {
${block((key) => BRAND.DARK[key])}
}

/* The accent over a ground no theme chooses, someone else's page, where the
   agent's pointer is drawn: the light theme's over a light page and the dark
   theme's over a dark one, whatever the window's own theme. */
[data-ui-profile] {
  --ui-color-accent-on-light: ${BRAND.LIGHT.ACCENT};
  --ui-color-accent-on-dark: ${BRAND.DARK.ACCENT};
}
`;
}

function uiGeistCss() {
  const steps = Object.entries(GEIST).flatMap(([scale, values]) =>
    Object.entries(values).map(([at, colors]) => [
      `--geist-${scale.toLowerCase().replaceAll("_", "-")}-${at}`,
      colors,
    ]),
  );

  const block = (value) => steps.map(([name, colors]) => `  ${name}: ${value(colors)};`).join("\n");

  const pair = (colors) =>
    colors.LIGHT === colors.DARK ? colors.LIGHT : `light-dark(${colors.LIGHT}, ${colors.DARK})`;

  return `/* Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
   geist.mjs and re-run it.

   Geist's colors (https://vercel.com/geist/colors), every step of every
   scale, both profiles, both themes. A role names one of these; none is
   drawn with directly. */

[data-ui-profile="desktop"] {
${block(pair)}
}

[data-ui-profile="web"],
[data-ui-profile="web"][data-ui-theme="light"] {
${block((colors) => colors.LIGHT)}
}

[data-ui-profile="web"][data-ui-theme="dark"] {
${block((colors) => colors.DARK)}
}
`;
}

function uiIdentityCss() {
  const block = (value) =>
    [
      ...IDENTITY.LIGHT.map((_, index) => `  --ui-color-identity-${index + 1}: ${value(index)};`),
      `  --ui-color-on-identity: ${IDENTITY.ON};`,
    ].join("\n");

  const pair = (index) =>
    IDENTITY.LIGHT[index] === IDENTITY.DARK[index]
      ? IDENTITY.LIGHT[index]
      : `light-dark(${IDENTITY.LIGHT[index]}, ${IDENTITY.DARK[index]})`;

  return `/* Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
   the IDENTITY table in brand-palette.mjs and re-run it.

   A person's disc (\`avatar.tsx\`) and a workspace's tile: six muted hues
   read off an id, each holding its white letter at AA on either ground. None
   is copper, so no one's disc reads as attention's beside a row. The iOS
   app's tile draws the same values (@repo/ui-native's identity-hues.ts). */

[data-ui-profile="desktop"] {
${block(pair)}
}

[data-ui-profile="web"],
[data-ui-profile="web"][data-ui-theme="light"] {
${block((index) => IDENTITY.LIGHT[index])}
}

[data-ui-profile="web"][data-ui-theme="dark"] {
${block((index) => IDENTITY.DARK[index])}
}
`;
}

function brandPaletteTs() {
  const theme = (values) =>
    tsRecord(
      Object.entries(values).map(([key, value]) => [key, `"${value}"`]),
      "    ",
    );

  const managerFaceFills = Object.entries(MANAGER_FACE)
    .map(
      ([name, [light, dark]]) => `  ${name.toLowerCase()}: { LIGHT: "${light}", DARK: "${dark}" },`,
    )
    .join("\n");

  const fileIconInks = Object.entries(FILE_ICON)
    .map(([name, [light, dark]]) => `  ${name}: { LIGHT: "${light}", DARK: "${dark}" },`)
    .join("\n");

  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in that script and re-run it.
//
// The brand's colors as plain values, from the table @repo/ui's brand.css
// is written from, for what reads no custom property: an email, a check of
// the palette's contrast, a Manager's face drawn as a picture.

export const BRAND_PALETTE = {
  LIGHT: {
${theme(BRAND.LIGHT)}
  },
  DARK: {
${theme(BRAND.DARK)}
  },
} as const;

// The fill a Manager's face is drawn in, by the word its color is stored as
// (@repo/features/manager-face's MANAGER_FACE_COLOR), in the light theme and
// the dark: the same values @repo/ui's manager-face.css names
// --ui-color-manager-face-*, which the iOS app's faces are filled with.
export const MANAGER_FACE_FILL = {
${managerFaceFills}
} as const;

// The file tree's palette, which a sidebar section's glyph and a Manager's
// glyph face wear their color in, in the light theme and the dark: the same
// values @repo/ui's file-icon.css names --file-icon-*.
export const FILE_ICON_INK = {
${fileIconInks}
} as const;
`;
}

function nativeBrandColorsTs() {
  const theme = (values) =>
    tsRecord(
      NATIVE_ROLES.map((key) => [key, `"${values[key]}"`]),
      "    ",
    );

  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in that script and re-run it.
//
// The brand's colors the iOS app draws with, from the table @repo/ui's
// brand.css is written from, in the light theme and the dark.

export const BRAND_COLOR = {
  LIGHT: {
${theme(BRAND.LIGHT)}
  },
  DARK: {
${theme(BRAND.DARK)}
  },
} as const;
`;
}

function nativeIdentityHuesTs() {
  const hues = (values) => `[${values.map((value) => `"${value}"`).join(", ")}]`;

  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the IDENTITY table in brand-palette.mjs and re-run it.
//
// The six hues a workspace's letter stands on, by the hue
// @repo/brand/identity's identityHue reads off its id, in the light
// theme and the dark: the same values @repo/ui's identity.css names
// --ui-color-identity-1 through -6.

export const IDENTITY_HUE = {
  LIGHT: ${hues(IDENTITY.LIGHT)},
  DARK: ${hues(IDENTITY.DARK)},
} as const;

// The letter's ink on every hue.
export const ON_IDENTITY = "${IDENTITY.ON}";
`;
}

function uiFileIconCss() {
  const inks = Object.entries(FILE_ICON)
    .map(
      ([name, [light, dark]]) =>
        `  --file-icon-${name.toLowerCase()}: light-dark(${light}, ${dark});`,
    )
    .join("\n");

  return `/* Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
   the FILE_ICON table in brand-palette.mjs and re-run it.

   A file's type icon in the file tree's own palette (\`@pierre/trees\`),
   which its shadow root keeps to itself, said again for a file drawn outside
   the tree, and the colors a sidebar section's glyph may wear. The iOS app
   draws the same values (@repo/ui-native's file-icon-inks.ts). */

:root {
${inks}
}
`;
}

function uiManagerFaceCss() {
  const fills = Object.entries(MANAGER_FACE)
    .map(
      ([name, [light, dark]]) =>
        `  --ui-color-manager-face-${name.toLowerCase()}: light-dark(${light}, ${dark});`,
    )
    .join("\n");

  return `/* Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
   the MANAGER_FACE table in brand-palette.mjs and re-run it.

   A Manager's face (\`manager-face.tsx\`): the soft fill a React Kawaii
   character's body is drawn in, one to each color a face may be. */

:root {
${fills}
}
`;
}

function nativeFileIconInksTs() {
  const inks = (at) =>
    Object.entries(FILE_ICON)
      .map(([name, pair]) => `    ${name}: "${pair[at]}",`)
      .join("\n");

  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the FILE_ICON table in brand-palette.mjs and re-run it.
//
// The file tree's palette, which a sidebar section's glyph wears its chosen
// color in, in the light theme and the dark: the same values @repo/ui's
// file-icon.css names --file-icon-*.

export const FILE_ICON_INK = {
  LIGHT: {
${inks(0)}
  },
  DARK: {
${inks(1)}
  },
} as const;
`;
}

function nativeManagerFaceFillsTs() {
  const fills = Object.entries(MANAGER_FACE)
    .map(
      ([name, [light, dark]]) => `  ${name.toLowerCase()}: { LIGHT: "${light}", DARK: "${dark}" },`,
    )
    .join("\n");

  return `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the MANAGER_FACE table in brand-palette.mjs and re-run it.
//
// The fill a Manager's face is drawn in, by the word its color is stored as,
// in the light theme and the dark: the disc an emoji face stands on, in the
// same values the app's config fills a character's body with and @repo/ui's
// manager-face.css names --ui-color-manager-face-*.

export const MANAGER_FACE_FILL = {
${fills}
} as const;
`;
}

function tableTs(table, indent = "  ") {
  const keyOf = (key) => (/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key));

  const quotedValue = (value) =>
    value.includes('"') && !value.includes("'") ? `'${value}'` : JSON.stringify(value);

  return Object.entries(table)
    .map(([key, value]) => `${indent}${keyOf(key)}: ${quotedValue(value)},`)
    .join("\n");
}

const FILE_TYPE_ICONS_FOLDER = "FileTypeIcons";

const FILE_TYPE_HEADER = `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the FILE_TYPE_INK table in brand-palette.mjs, or update @pierre/trees, and re-run it.`;

function fileTypeInkTs() {
  return `${FILE_TYPE_HEADER}
//
// Each file type's ink in the file tree's palette (FILE_ICON), by the type
// the tree resolves a file's name to; a type left out takes the muted ink.
// The iOS app reads the same table (@repo/ui-native's file-type-icons.ts).

export const FILE_TYPE_INK = {
${tableTs(FILE_TYPE_INK)}
} as const;
`;
}

function fileTypeInks(type) {
  const ink = FILE_TYPE_INK[type];

  return ink === undefined ? [BRAND.LIGHT.TEXT_MUTED, BRAND.DARK.TEXT_MUTED] : FILE_ICON[ink];
}

function fileTypeIconArtTs() {
  const art = Object.entries(fileTypeIconArt())
    .map(([type, svg]) => {
      const [light, dark] = fileTypeInks(type);
      const inked = (ink) => `'${svg.replaceAll("currentColor", ink)}'`;

      return `  ${type}: {\n    LIGHT: ${inked(light)},\n    DARK: ${inked(dark)},\n  },`;
    })
    .join("\n");

  return `${FILE_TYPE_HEADER}
//
// Each file type's icon, the file tree's own art (\`@pierre/trees\`' complete
// set), as a standalone SVG in its ink (FILE_TYPE_INK) in the light theme and
// the dark, which the iOS app's catalog holds in its folder (FILE_TYPE_ICONS_FOLDER).

export const FILE_TYPE_ICONS_FOLDER = "${FILE_TYPE_ICONS_FOLDER}";

export const FILE_TYPE_ICON_ART = {
${art}
} as const;
`;
}

function nativeFileTypeIconsTs() {
  const rules = fileTypeRules();
  const types = Object.keys(fileTypeIconArt());

  return `${FILE_TYPE_HEADER}
//
// Which type a file's name takes, as the window's file tree resolves it
// (\`@pierre/trees\`' complete set): by its whole name, then by each of its
// extensions, an override of the complete set before the shared table. The
// app's catalog holds each type's icon, by its type's name, in its ink
// (@repo/brand's file-type-icon-art.ts), in FILE_TYPE_ICONS_FOLDER.

const FILE_TYPES = [
${types.map((type) => `  ${JSON.stringify(type)},`).join("\n")}
] as const;

export type FileType = (typeof FILE_TYPES)[number];

export const FILE_TYPE_ICONS_FOLDER = "${FILE_TYPE_ICONS_FOLDER}";

export const FILE_TYPE_BY_NAME = {
${tableTs(rules.byName)}
} as const satisfies Record<string, FileType>;

export const FILE_TYPE_BY_EXTENSION = {
${tableTs(rules.byExtension)}
} as const satisfies Record<string, FileType>;

export const FILE_TYPE_EXTENSION_OVERRIDES = {
${tableTs(rules.extensionOverrides)}
} as const satisfies Record<string, FileType>;
`;
}

const valueOn = ({ VALUE }, platform) => VALUE[platform] ?? VALUE;

const tokensOn = (scale, platform) => scale.filter((token) => token[platform] !== undefined);

const ON_GRID = (token) => !token.OFF_GRID;

const OFF_GRID = (token) => token.OFF_GRID === true;

const iosScale = (scale, onScale) =>
  tsRecord(
    tokensOn(scale, PLATFORM.IOS)
      .filter(onScale)
      .map((token) => [token.IOS, valueOn(token, PLATFORM.IOS)]),
  );

const webScale = (prefix, scale) =>
  tokensOn(scale, PLATFORM.WEB)
    .map((token) => `  --ui-${prefix}-${token.WEB}: ${valueOn(token, PLATFORM.WEB)}px;`)
    .join("\n");

function uiScaleCss() {
  return `/* Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
   the tables in scale-tokens.mjs and re-run it. */

:root {
${webScale("space", SPACE)}

${webScale("radius", RADIUS)}

${ICON.map((side) => `  --ui-icon-${side}: ${side}px;`).join("\n")}

${Object.entries(WEIGHT)
  .map(([name, weight]) => `  --ui-weight-${name.toLowerCase()}: ${weight};`)
  .join("\n")}
}
`;
}

const NATIVE_SCALE_HEADER = `// Generated by packages/brand/scripts/generate-surface-shared.mjs. Do not edit by hand: change
// the tables in scale-tokens.mjs, or a size only the iOS app draws at in that script, and re-run it.`;

function nativeSpaceTs() {
  return `${NATIVE_SCALE_HEADER}

export const SPACE = {
${iosScale(SPACE, ON_GRID)}
} as const;

export const SPACE_OFF_GRID = {
${iosScale(SPACE, OFF_GRID)}
} as const;

export const RADIUS = {
${iosScale(RADIUS, ON_GRID)}
} as const;

export const RADIUS_OFF_GRID = {
${iosScale(RADIUS, OFF_GRID)}
} as const;

export const GLYPH_GAP = {
  COMPACT: SPACE.S1,
  REGULAR: SPACE_OFF_GRID.S1_5,
  ROW: SPACE.S2,
  MESSAGE: SPACE.S3,
} as const;

export const CARD_SIZE = {
  RADIUS: RADIUS.M,
  EDGE: 1,
  PADDING: SPACE.S3,
  SIDES: SPACE.S3 * 2,
  GAP: SPACE.S2,
  TILE_WIDTH: 120,
} as const;

export const READING_WIDTH = 720;

export const MARK_SIZE = {
  UNREAD: 9,
  DOT: 6,
  GLYPH: 16,
  INLINE_GLYPH: 14,
  CHEVRON: 13,
  SMALL_GLYPH: 12,
  LEAD: 20,
  ACTION_GLYPH: 22,
  ROW_MARK: 24,
  ROW_RAIL: 30,
  FORM_GLYPH: 17,
  SECTION_GLYPH: 20,
  FOLD: 12,
  WRITER: 20,
  MESSAGE_FACE: 36,
  CHAT_FACE: 40,
  KIND_BADGE: 18,
  AVATAR: 28,
  FACE: 16,
  MENU_PHOTO: 20,
  BAR_FACE: 32,
  COLUMN_BAR_FACE: 26,
  APP_ICON: 40,
  VIDEO_PLAY: 44,
  ROUND_BUTTON: 32,
  THUMBNAIL: 56,
  AUTH_MARK: 56,
  DETACH: 9,
  PROGRESS_BAR: 4,
  SCRUB_PRESS: 28,
  WAVE: 24,
  WAVE_BAR: 2,
  WAVE_GAP: 2,
  ICON_CHOICE: 30,
  FACE_CHOICE: 36,
  FACE_HERO: 84,
  FACE_HERO_GLYPH: 44,
  FACE_SWATCH: 34,
  FACE_SWATCH_RING: 42,
  CLEAR_FIELD: 18,
  PICKER_MARK: 22,
  RULE: 2,
  FACE_DISC_LEAST: 12,
  HEAD_FACE: 72,
  ACCOUNT_FACE: 36,
  ROW_FACE: 28,
  ROW_PICTURE: 28,
  SETTINGS_GLYPH: 15,
  SETTINGS_LEAD: 28,
  PICKED: 15,
  CONNECTION: 24,
  PROVIDER: 18,
  BADGE_OUT: 3,
  BADGE_RING: 2,
  SWITCHER_CHEVRON: 10,
  CORNER_DOT_GAP: 1.5,
  WORKING: { SIDE: 16, CELL: 3, PITCH: 5, INSET: 1.5 },
  CHANGE_BAR: 3,
  QUOTE_RULE: 3,
  RING: 2,
  RINGED_ROOM: 10,
} as const;

export const LINEAGE_SIZE = {
  LINE: 1,
  HALF_LINE: 0.5,
  RADIUS: RADIUS.S,
  PAST_CORNER: SPACE.S3,
  GAP: SPACE_OFF_GRID.S0_5,
  SIDEBAR_REACH: SPACE.S1,
} as const;

export const PRESS_SIZE = 44;

export const BAR_LINE_HEIGHT = PRESS_SIZE + SPACE_OFF_GRID.S0_5 * 2;

export const ROW_MIN_HEIGHT = PRESS_SIZE;

export const LAYOUT_MARGIN = {
  NARROW: SPACE.S4,
  WIDE: SPACE.S5,
  WIDE_MIN_WIDTH: 414,
} as const;

export const LAYOUT_SIZE = {
  HIDDEN_VIEW: 1,
  CARD_LINE: 28,
  SUGGESTION_ROW: 50,
  SCRUB_LEAST_WIDTH: 80,
  MEDIA_LEAST_HEIGHT: 120,
  FILE_CHIP_WIDTH: 200,
  FOLDED_DESCRIPTION: 264,
  PREVIEW_WIDTH: 340,
  BACKGROUND_PREVIEW: 180,
  AUTH_COLUMN_WIDTH: 360,
  AUTH_TALLEST: 640,
  FOLD_FADE: 44,
  MEDIA: { WIDTH: 280, HEIGHT: 360 },
  MEDIA_TILE: 200,
  MODEL_POPOVER: { WIDTH: 375, HEIGHT: 600 },
  USAGE_BAR: { WIDTH: 48, HEIGHT: MARK_SIZE.PROGRESS_BAR },
  TABLE_COLUMN: { MIN: 48, MAX: 260 },
  MESSAGE: {
    WRITER_GAP: SPACE.S6,
    RUN_GAP: SPACE_OFF_GRID.S1_5,
    LANDED_ROOM: { OPEN: SPACE.S2, JOINED: 3 },
    SEAT: MARK_SIZE.CHAT_FACE + GLYPH_GAP.MESSAGE,
    WORDS_INSET: LAYOUT_MARGIN.NARROW + MARK_SIZE.CHAT_FACE + GLYPH_GAP.MESSAGE,
  },
  SECTION_PART: {
    UNDER_ROW: 5,
    HEAD_HEIGHT: PRESS_SIZE,
    HEAD_GAP: SPACE_OFF_GRID.S5_5,
    UNHEADED_GAP: 44,
    FIRST_CARD_GAP: 35,
  },
  CARD_HEAD: { HORIZONTAL: 36, TOP: SPACE.S5, BOTTOM: SPACE.S6 },
  SIDEBAR: {
    ROW: 52,
    HEAD: 48,
    SECTION_GAP: SPACE_OFF_GRID.S2_5,
    INSET: SPACE.S8,
    AGENT_INSET: 36,
    HEAD_END: SPACE.S10,
  },
  INLINE_GLYPH_REACH: (PRESS_SIZE - MARK_SIZE.INLINE_GLYPH) / 2,
  HOME_ROW: {
    VERTICAL: (PRESS_SIZE - MARK_SIZE.ROW_MARK) / 2,
    GAP: SPACE.S3,
    NEST: SPACE_OFF_GRID.S4_5,
  },
  OUTLINED_BUTTON: { HEIGHT: SPACE.S8, RADIUS: RADIUS_OFF_GRID.BLOCK },
  SYSTEM_BUTTON: { HEIGHT: 34, REACH: 5 },
  SMALL_SYSTEM_BUTTON: { HEIGHT: 28, REACH: 8 },
  REACTION: { HEIGHT: 26 },
  CHIP_ROW: { HEIGHT: SPACE.S8, PRESS: PRESS_SIZE },
  RECIPIENT_FIELD: { HEIGHT: SPACE.S12 },
  RECIPIENT_ROW: { HEIGHT: 56 },
  TITLE_MENU: {
    WIDTH: PRESS_SIZE,
    HEIGHT: 36,
    MAX_WIDTH: 320,
    BAR_RESERVE: 144,
    RAIL_RESERVE: 48,
  },
  INBOX_ROW: { FACE: MARK_SIZE.MESSAGE_FACE },
  DOCKED_TRAY: {
    HEAD_MIN: PRESS_SIZE,
    CONTEXT_FOLDED: 96,
    BODY_MIN: 140,
    BODY_MAX: 480,
    COLUMN_MAX: READING_WIDTH + SPACE.S4 * 2,
  },
} as const;

export const BADGE_INSET = {
  HORIZONTAL: SPACE_OFF_GRID.S1_5,
  VERTICAL: SPACE_OFF_GRID.S0_5,
} as const;

export const MESSAGE_FOOT = {
  GAP: SPACE.S2,
  PILL_GAP: SPACE.S1,
  CHIP_HEIGHT: LAYOUT_SIZE.REACTION.HEIGHT,
  CHIP_CORNER: LAYOUT_SIZE.REACTION.HEIGHT / 2,
  REPLIES_HEIGHT: SPACE.S6,
  CHIP_INSET: SPACE.S2,
  FACE_GAP: SPACE.S1,
} as const;

export const COMPOSER_SIZE = {
  ROUND_MARGIN: 6,
} as const;

export const GLASS_SHADOW_ROOM = SPACE_OFF_GRID.S0_5;

export const BAR_RADIUS = 24;

export const ROUND_EDGE = 12;

export const RULED_WORDS_INSET = 13;

export const ROW_INSET = {
  GUTTER: SPACE.S2,
  VERTICAL: 11,
  MARKED_VERTICAL: SPACE_OFF_GRID.S2_5,
  THREAD_VERTICAL: SPACE.S2,
  THREAD_LINE_GAP: 3,
  THREAD_PREVIEW_GAP: SPACE_OFF_GRID.S0_5,
  ACTIVITY_VERTICAL: SPACE.S3,
  ACTIVITY_LINE_GAP: SPACE_OFF_GRID.S0_5,
  FILL: SPACE_OFF_GRID.S0_5,
  UNREAD_LEAD: 17,
  CARD_HORIZONTAL: SPACE.S3,
  CARD_VERTICAL: SPACE_OFF_GRID.S2_5,
  CARD_PIP_OFFSET: SPACE.S2,
  CARD_TEXT: SPACE.S3 + MARK_SIZE.ROW_RAIL + SPACE_OFF_GRID.S2_5,
} as const;

export const LEAD_COLUMN = {
  ROW: { gutter: ROW_INSET.GUTTER, width: MARK_SIZE.LEAD, mark: MARK_SIZE.INLINE_GLYPH, span: 28 },
  RAIL: {
    gutter: 0,
    width: MARK_SIZE.ROW_RAIL,
    mark: MARK_SIZE.GLYPH,
    span: MARK_SIZE.ROW_RAIL,
  },
  TASK: {
    gutter: 0,
    width: MARK_SIZE.ROW_MARK,
    mark: MARK_SIZE.ROW_MARK,
    span: MARK_SIZE.ROW_MARK,
  },
  FORM: {
    gutter: 0,
    width: MARK_SIZE.FORM_GLYPH,
    mark: MARK_SIZE.FORM_GLYPH,
    span: MARK_SIZE.FORM_GLYPH,
  },
  FACE: {
    gutter: 0,
    width: MARK_SIZE.ROW_FACE,
    mark: MARK_SIZE.ROW_FACE,
    span: MARK_SIZE.ROW_FACE,
  },
  SIDEBAR: {
    gutter: 0,
    width: MARK_SIZE.ROW_MARK,
    mark: MARK_SIZE.ROW_MARK,
    span: MARK_SIZE.ROW_MARK,
  },
  RECIPIENT: {
    gutter: 0,
    width: MARK_SIZE.MESSAGE_FACE,
    mark: MARK_SIZE.MESSAGE_FACE,
    span: MARK_SIZE.MESSAGE_FACE,
  },
} as const;

export type LeadColumn = (typeof LEAD_COLUMN)[keyof typeof LEAD_COLUMN];
`;
}

function nativeTypeTs() {
  return `${NATIVE_SCALE_HEADER}

export const TYPE_ROLE = {
  ROW_LEAD: "headline",
  ROW_SUBJECT: "subheadline",
  ROW_TITLE: "body",
  ROW_LINE: "subheadline",
  TIME: "footnote",
  TAG: "footnote",
  ROW_TAG: "subheadline",
  GROUP_HEADER: "footnote",
  GROUP_FOOTER: "footnote",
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

export const MONOSPACE_FONT = "${FONT.MONOSPACE}";

export const LINE_HEIGHT_SCALE = ${IOS_LINE_HEIGHT.SCALE};

export const TEXT_FONT = "${FONT.TEXT}";

export const TEXT_SIZE = {
${tsRecord(Object.entries(IOS_TEXT_SIZE))}
} as const;

export const PROSE_SIZE = TEXT_SIZE.BODY;

export const ROLE_SIZE = {
  ROW_TITLE: TEXT_SIZE.BODY,
  WRITER: TEXT_SIZE.CALLOUT,
  ROW_LINE: TEXT_SIZE.SUBHEADLINE,
  TIME: TEXT_SIZE.FOOTNOTE,
  STAMP: TEXT_SIZE.CAPTION,
  BADGE: TEXT_SIZE.CAPTION_2,
  MESSAGE: { SIZE: TEXT_SIZE.BODY, LINE_HEIGHT: ${IOS_LINE_HEIGHT.MESSAGE} },
  INBOX_PREVIEW: { SIZE: TEXT_SIZE.SUBHEADLINE, LINE_HEIGHT: ${IOS_LINE_HEIGHT.INBOX_PREVIEW} },
} as const;

export const BAR_TITLE = {
  SCREEN: { fontFamily: TEXT_FONT, fontSize: TEXT_SIZE.HEADLINE, fontWeight: "${WEIGHT.SEMIBOLD}" },
  PATH: { fontFamily: TEXT_FONT, fontSize: TEXT_SIZE.FOOTNOTE, fontWeight: "${WEIGHT.MEDIUM}" },
  LEADING: { fontFamily: TEXT_FONT, fontSize: TEXT_SIZE.TITLE_2, fontWeight: "${WEIGHT.BOLD}" },
} as const;

export const ACCESSIBILITY_SCALE = 1.4;
`;
}

const outputs = [
  [join(UI_TOKENS, "scale.css"), uiScaleCss()],
  [join(UI_NATIVE_TOKENS, "space.ts"), nativeSpaceTs()],
  [join(UI_NATIVE_TOKENS, "type.ts"), nativeTypeTs()],
  [join(SURFACE, "motion-tokens.ts"), motionTokensTs()],
  [join(SURFACE, "provider-mark-paths.ts"), providerMarkPathsTs()],
  [join(UI_TOKENS, "motion-tokens.css"), uiMotionTokensCss()],
  [join(SURFACE, "brand-palette.ts"), brandPaletteTs()],
  [join(UI_TOKENS, "geist.css"), uiGeistCss()],
  [join(UI_TOKENS, "brand.css"), uiBrandCss()],
  [join(UI_NATIVE_TOKENS, "brand-colors.ts"), nativeBrandColorsTs()],
  [join(UI_TOKENS, "identity.css"), uiIdentityCss()],
  [join(UI_NATIVE_TOKENS, "identity-hues.ts"), nativeIdentityHuesTs()],
  [join(UI_TOKENS, "file-icon.css"), uiFileIconCss()],
  [join(UI_NATIVE_TOKENS, "file-icon-inks.ts"), nativeFileIconInksTs()],
  [join(UI_NATIVE_TOKENS, "manager-face-fills.ts"), nativeManagerFaceFillsTs()],
  [join(UI_TOKENS, "manager-face.css"), uiManagerFaceCss()],
  [join(SURFACE, "lucide-symbols.ts"), lucideSymbolsTs()],
  [join(UI_NATIVE_TOKENS, "lucide-symbols.ts"), nativeLucideSymbolsTs()],
  [join(UI_NATIVE_TOKENS, "every-lucide-symbol.ts"), nativeEveryLucideTs()],
  [join(SURFACE, "task-status-marks.ts"), taskStatusMarksTs()],
  [join(SURFACE, "task-status-symbols.ts"), taskStatusSymbolsTs()],
  [join(UI_NATIVE_TOKENS, "task-status-symbols.ts"), nativeTaskStatusSymbolsTs()],
  [join(SURFACE, "product-mark-symbol.ts"), productMarkSymbolTs()],
  [join(UI_NATIVE_TOKENS, "product-mark-symbol.ts"), nativeProductMarkSymbolTs()],
  [join(SURFACE, "file-type-ink.ts"), fileTypeInkTs()],
  [join(SURFACE, "file-type-icon-art.ts"), fileTypeIconArtTs()],
  [join(UI_NATIVE_TOKENS, "file-type-icons.ts"), nativeFileTypeIconsTs()],
];

for (const [path, content] of outputs) {
  put(path, content);
  written.push(path);
}

if (!CHECK_ONLY) {
  process.stdout.write(`${written.length} generated files written\n`);
} else if (stale.length > 0) {
  process.stderr.write(
    `${stale.length} generated file(s) no longer match this script:\n${stale.join("\n")}\n` +
      "Run: node packages/brand/scripts/generate-surface-shared.mjs\n",
  );
  process.exit(1);
} else {
  process.stdout.write(`${written.length} generated files are up to date\n`);
}
