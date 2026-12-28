import type { IntegrationProvider } from "@repo/features/integration-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_FACE_GLYPH_INK } from "@repo/features/manager-face-ink";
import type { ModelProvider } from "@repo/features/models-wire";
import {
  knownTaskSectionIcon,
  type LooseTaskSectionIcon,
  type TaskSectionIcon,
  type TaskSectionIconColor,
} from "@repo/features/task-section-wire";
import {
  TASK_PRIORITY_WORDS,
  TASK_STATUS_TONE,
  TASK_STATUS_WORDS,
} from "@repo/features/task-standing-words";
import { TASK_STATUS, type TaskPriority, type TaskStatus } from "@repo/features/task-wire";
import type { ConnectAgent } from "@repo/features/write-via";
import {
  GLYPH,
  type Glyph,
  glyphImage,
  type MarkLayer,
  runActionGlyph,
  sectionEmoji,
  sectionGlyph,
  UNASSIGNED_UNDER,
} from "./glyph.js";
import { INTEGRATION_MARK_ASSET } from "./integration-marks.js";
import {
  managerFaceAsset,
  managerFaceEdge,
  managerFaceFill,
  managerFaceGlyph,
} from "./manager-face-look.js";
import { HARNESS_MARK_ASSET, REPOSITORY_CORNER } from "./mark-look.js";
import { sectionGlyphColor } from "./section-ink.js";
import {
  PRIORITY_MARK_SYMBOL,
  PRIORITY_MARK_TONE,
  priorityMarkUnder,
  STATUS_MARK_SYMBOL,
} from "./status-mark-model.js";
import { MARK_SIZE } from "./tokens/space.js";
import { STATUS_TONE, type StatusTone } from "./tokens/status-tone.js";
import { APP_MARK, VIA_MARK } from "./via-mark-model.js";

export const ROW_ACTION_TONE = {
  NEUTRAL: "neutral",
  DESTRUCTIVE: "destructive",
  READ: "read",
  REMIND: "remind",
  DONE: "done",
  PIN: "pin",
  ARCHIVE: "archive",
} as const;

export type RowActionTone = (typeof ROW_ACTION_TONE)[keyof typeof ROW_ACTION_TONE];

export type RowAction = {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly detail?: string | undefined;
  readonly tone: RowActionTone;
  readonly onPress: () => void;
  readonly disabled?: boolean | undefined;
  readonly heard?: string | undefined;
};

declare const MENU_PHOTO_FILE: unique symbol;

export type MenuPhotoFile = string & { readonly [MENU_PHOTO_FILE]: true };

export function menuPhotoFile(address: string): MenuPhotoFile | undefined {
  if (!address.startsWith("file://")) return undefined;

  // SAFETY: the address names a file on this device, which is all the brand claims.
  return address as MenuPhotoFile;
}

export const CHOICE_MARK = {
  STATUS: "status",
  PRIORITY: "priority",
  PERSON: "person",
  UNASSIGNED: "unassigned",
  EMOJI: "emoji",
  INTEGRATION: "integration",
  MANAGER: "manager",
  HARNESS: "harness",
  APP: "app",
  REPOSITORY: "repository",
  SECTION_GLYPH: "section-glyph",
} as const;

export type ChoiceMark =
  | { readonly kind: typeof CHOICE_MARK.STATUS; readonly status: TaskStatus }
  | { readonly kind: typeof CHOICE_MARK.PRIORITY; readonly priority: TaskPriority }
  | { readonly kind: typeof CHOICE_MARK.PERSON; readonly photo: MenuPhotoFile | undefined }
  | { readonly kind: typeof CHOICE_MARK.UNASSIGNED }
  | { readonly kind: typeof CHOICE_MARK.EMOJI; readonly emoji: string }
  | { readonly kind: typeof CHOICE_MARK.INTEGRATION; readonly provider: IntegrationProvider }
  | {
      readonly kind: typeof CHOICE_MARK.MANAGER;
      readonly face: ManagerFace;
    }
  | { readonly kind: typeof CHOICE_MARK.HARNESS; readonly provider: ModelProvider }
  | { readonly kind: typeof CHOICE_MARK.APP; readonly agent: ConnectAgent }
  | {
      readonly kind: typeof CHOICE_MARK.REPOSITORY;
      readonly repository: string;
      readonly picture: MenuPhotoFile | undefined;
    }
  | {
      readonly kind: typeof CHOICE_MARK.SECTION_GLYPH;
      readonly glyph: Glyph;
      readonly color: TaskSectionIconColor | undefined;
    };

export type MenuLead =
  | { readonly mark: ChoiceMark; readonly symbol?: undefined }
  | { readonly symbol?: Glyph | undefined; readonly mark?: undefined };

export function taskLead(status: TaskStatus | undefined): MenuLead {
  return { mark: { kind: CHOICE_MARK.STATUS, status: status ?? TASK_STATUS.TODO } };
}

export function agentLead(
  harness: ModelProvider | undefined,
  face?: ManagerFace | undefined,
): MenuLead {
  if (face !== undefined) return { mark: { kind: CHOICE_MARK.MANAGER, face } };

  return harness === undefined
    ? { symbol: GLYPH.AGENT }
    : { mark: { kind: CHOICE_MARK.HARNESS, provider: harness } };
}

export function runActionLead(icon: LooseTaskSectionIcon | undefined): MenuLead {
  const known = icon === undefined ? undefined : knownTaskSectionIcon(icon);
  const emoji = sectionEmoji(known);

  if (emoji !== undefined) return { mark: { kind: CHOICE_MARK.EMOJI, emoji } };

  const glyph = runActionGlyph(known);
  const color = sectionGlyphColor(known);

  return color === undefined
    ? { symbol: glyph }
    : { mark: { kind: CHOICE_MARK.SECTION_GLYPH, glyph, color } };
}

type LedItem = MenuLead & { readonly detail?: string | undefined };

export type MenuChoice = {
  readonly label: string;
  readonly id?: string | undefined;
  readonly detail?: string | undefined;
  readonly on: boolean;
  readonly onPress: () => void;
  readonly heard?: string | undefined;
} & MenuLead;

export type ChoiceLook =
  | {
      readonly kind: typeof MENU_ICON.GLYPH;
      readonly glyph: Glyph;
      readonly tone?: StatusTone | undefined;
      readonly section?: TaskSectionIconColor | undefined;
      readonly under?: MarkLayer | undefined;
    }
  | {
      readonly kind: typeof MENU_ICON.PHOTO;
      readonly photo: MenuPhotoFile;
      readonly corner?: number | undefined;
      readonly fallback: Glyph;
    }
  | {
      readonly kind: typeof MENU_ICON.EMOJI;
      readonly emoji: string;
      readonly disc?: EmojiDisc | undefined;
    }
  | {
      readonly kind: typeof MENU_ICON.MARK;
      readonly asset: string;
      readonly sized: boolean;
    };

type EmojiDisc = {
  readonly light: string;
  readonly dark: string;
  readonly edge?: string | undefined;
};

export function markLook(mark: ChoiceMark): ChoiceLook {
  switch (mark.kind) {
    case CHOICE_MARK.STATUS:
      return {
        kind: MENU_ICON.GLYPH,
        glyph: STATUS_MARK_SYMBOL[mark.status],
        tone: TASK_STATUS_TONE[mark.status],
      };
    case CHOICE_MARK.PRIORITY:
      return {
        kind: MENU_ICON.GLYPH,
        glyph: PRIORITY_MARK_SYMBOL[mark.priority],
        tone: PRIORITY_MARK_TONE[mark.priority],
        under: priorityMarkUnder(mark.priority),
      };
    case CHOICE_MARK.PERSON:
      return mark.photo === undefined
        ? { kind: MENU_ICON.GLYPH, glyph: GLYPH.PERSON }
        : { kind: MENU_ICON.PHOTO, photo: mark.photo, fallback: GLYPH.PERSON };
    case CHOICE_MARK.UNASSIGNED:
      return {
        kind: MENU_ICON.GLYPH,
        glyph: GLYPH.UNASSIGNED,
        tone: STATUS_TONE.NEUTRAL,
        under: UNASSIGNED_UNDER,
      };
    case CHOICE_MARK.EMOJI:
      return { kind: MENU_ICON.EMOJI, emoji: mark.emoji };
    case CHOICE_MARK.INTEGRATION:
      return { kind: MENU_ICON.MARK, asset: INTEGRATION_MARK_ASSET[mark.provider], sized: false };
    case CHOICE_MARK.HARNESS:
      return { kind: MENU_ICON.MARK, asset: HARNESS_MARK_ASSET[mark.provider], sized: true };
    case CHOICE_MARK.APP: {
      const app = APP_MARK[mark.agent];

      return app.kind === VIA_MARK.ASSET
        ? { kind: MENU_ICON.MARK, asset: app.asset, sized: true }
        : { kind: MENU_ICON.GLYPH, glyph: app.glyph };
    }

    case CHOICE_MARK.REPOSITORY:
      return mark.picture === undefined
        ? { kind: MENU_ICON.GLYPH, glyph: GLYPH.REPOSITORY }
        : {
            kind: MENU_ICON.PHOTO,
            photo: mark.picture,
            corner: REPOSITORY_CORNER,
            fallback: GLYPH.REPOSITORY,
          };
    case CHOICE_MARK.MANAGER: {
      const glyph = managerFaceGlyph(mark.face);

      if (glyph !== undefined)
        return { kind: MENU_ICON.GLYPH, glyph, section: MANAGER_FACE_GLYPH_INK[mark.face.color] };

      return mark.face.emoji === undefined
        ? { kind: MENU_ICON.MARK, asset: managerFaceAsset(mark.face, false), sized: false }
        : {
            kind: MENU_ICON.EMOJI,
            emoji: mark.face.emoji,
            disc: {
              light: managerFaceFill(mark.face, false),
              dark: managerFaceFill(mark.face, true),
              edge: managerFaceEdge(false),
            },
          };
    }

    case CHOICE_MARK.SECTION_GLYPH:
      return { kind: MENU_ICON.GLYPH, glyph: mark.glyph, section: mark.color };
  }
}

export function choiceLook(choice: MenuLead): ChoiceLook | undefined {
  if (choice.mark !== undefined) return markLook(choice.mark);

  return choice.symbol === undefined ? undefined : { kind: MENU_ICON.GLYPH, glyph: choice.symbol };
}

export function pickedLook(look: ChoiceLook): ChoiceLook {
  return look.kind === MENU_ICON.MARK ? { ...look, sized: true } : look;
}

type ChoicePress = Pick<MenuChoice, "on" | "onPress" | "id" | "detail" | "heard">;

export function statusChoice(status: TaskStatus, press: ChoicePress): MenuChoice {
  return { label: TASK_STATUS_WORDS[status], mark: { kind: CHOICE_MARK.STATUS, status }, ...press };
}

export function priorityChoice(priority: TaskPriority, press: ChoicePress): MenuChoice {
  return {
    label: TASK_PRIORITY_WORDS[priority],
    mark: { kind: CHOICE_MARK.PRIORITY, priority },
    ...press,
  };
}

export function personChoice(
  name: string,
  photo: MenuPhotoFile | undefined,
  press: ChoicePress,
): MenuChoice {
  return { label: name, mark: { kind: CHOICE_MARK.PERSON, photo }, ...press };
}

export function repositoryChoice(
  repository: string,
  picture: MenuPhotoFile | undefined,
  press: ChoicePress,
): MenuChoice {
  return {
    label: repository,
    mark: { kind: CHOICE_MARK.REPOSITORY, repository, picture },
    ...press,
  };
}

export function sectionChoice(
  title: string,
  icon: TaskSectionIcon | undefined,
  press: ChoicePress,
): MenuChoice {
  const emoji = sectionEmoji(icon);

  const mark: ChoiceMark =
    emoji === undefined
      ? {
          kind: CHOICE_MARK.SECTION_GLYPH,
          glyph: sectionGlyph(icon),
          color: sectionGlyphColor(icon),
        }
      : { kind: CHOICE_MARK.EMOJI, emoji };

  return { label: title, mark, ...press };
}

export function unassignedChoice(label: string, press: ChoicePress): MenuChoice {
  return { label, mark: { kind: CHOICE_MARK.UNASSIGNED }, ...press };
}

export const SUBMENU_LOOK = {
  MENU: "menu",
  QUICK_ROW: "quickRow",
} as const;

type SubmenuLook = (typeof SUBMENU_LOOK)[keyof typeof SUBMENU_LOOK];

export type RowSubmenu = {
  readonly label: string;
  readonly symbol: Glyph;
  readonly look?: SubmenuLook | undefined;
  readonly picture?: string | undefined;
  readonly choices: readonly MenuChoice[];
  readonly submenus?: readonly RowSubmenu[] | undefined;
  readonly actions?: readonly RowAction[] | undefined;
  readonly tone?: RowActionTone | undefined;
};

export type RowSwipe = RowAction | RowSubmenu;

export type LongPressGroup = readonly RowSwipe[];

export type MenuItem = RowSwipe | MenuChoice;

export type MenuGroup = readonly MenuItem[];

export const MENU_NODE = {
  ACT: "act",
  CHOICE: "choice",
  MENU: "menu",
} as const;

export const MENU_ICON = {
  GLYPH: "glyph",
  PHOTO: "photo",
  MARK: "mark",
  EMOJI: "emoji",
} as const;

type MenuIcon =
  | {
      readonly kind: typeof MENU_ICON.GLYPH;
      readonly asset?: string | undefined;
      readonly system?: string | undefined;
      readonly color?: string | undefined;
      readonly under?: { readonly asset: string; readonly opacity: number } | undefined;
    }
  | {
      readonly kind: typeof MENU_ICON.PHOTO;
      readonly photo: MenuPhotoFile;
      readonly size: number;
      readonly corner?: number | undefined;
    }
  | {
      readonly kind: typeof MENU_ICON.MARK;
      readonly asset: string;
      readonly size?: number | undefined;
    }
  | {
      readonly kind: typeof MENU_ICON.EMOJI;
      readonly emoji: string;
      readonly size: number;
      readonly disc?: EmojiDisc | undefined;
    };

export type MenuNode =
  | {
      readonly kind: typeof MENU_NODE.ACT;
      readonly label: string;
      readonly detail?: string | undefined;
      readonly icon?: MenuIcon | undefined;
      readonly destructive: boolean;
      readonly disabled: boolean;
      readonly tint?: string | undefined;
      readonly heard: string;
    }
  | {
      readonly kind: typeof MENU_NODE.CHOICE;
      readonly label: string;
      readonly detail?: string | undefined;
      readonly icon?: MenuIcon | undefined;
      readonly on: boolean;
      readonly heard: string;
    }
  | {
      readonly kind: typeof MENU_NODE.MENU;
      readonly label: string;
      readonly icon?: MenuIcon | undefined;
      readonly tint?: string | undefined;
      readonly look?: typeof SUBMENU_LOOK.QUICK_ROW | undefined;
      readonly nodes: readonly MenuNode[];
    };

export type MenuInks = {
  readonly act: string;
  readonly tone: (tone: StatusTone) => string;
  readonly section: (color: TaskSectionIconColor) => string;
};

export type SwipeEdgeTree = { readonly full: boolean; readonly nodes: readonly MenuNode[] };

const ASKS_FIRST: ReadonlySet<RowActionTone> = new Set([
  ROW_ACTION_TONE.DESTRUCTIVE,
  ROW_ACTION_TONE.ARCHIVE,
]);

export function isSubmenu(item: MenuItem): item is RowSubmenu {
  return "choices" in item;
}

function isChoice(item: MenuItem): item is MenuChoice {
  return "on" in item;
}

function submenuItems(submenu: RowSubmenu): MenuGroup {
  return [...submenu.choices, ...(submenu.submenus ?? []), ...(submenu.actions ?? [])];
}

export function submenuGroups(submenu: RowSubmenu): readonly MenuGroup[] {
  return [submenu.choices, submenu.submenus ?? [], submenu.actions ?? []];
}

function glyphIcon(glyph: Glyph, color?: string, under?: MarkLayer): MenuIcon {
  const image = glyphImage(glyph);

  return {
    kind: MENU_ICON.GLYPH,
    ...("assetName" in image ? { asset: image.assetName } : { system: image.systemName }),
    color,
    under: under === undefined ? undefined : { asset: under.glyph, opacity: under.opacity },
  };
}

export function saysUnder(choice: MenuLead): boolean {
  const look = choiceLook(choice);

  return look?.kind !== MENU_ICON.MARK || look.sized;
}

function lookInk(
  look: {
    readonly tone?: StatusTone | undefined;
    readonly section?: TaskSectionIconColor | undefined;
  },
  inks: MenuInks,
): string | undefined {
  if (look.section !== undefined) return inks.section(look.section);

  return look.tone === undefined ? undefined : inks.tone(look.tone);
}

function choiceIcon(choice: LedItem, inks: MenuInks): MenuIcon | undefined {
  const look = choiceLook(choice);

  switch (look?.kind) {
    case undefined:
      return undefined;
    case MENU_ICON.MARK:
      return {
        kind: MENU_ICON.MARK,
        asset: look.asset,
        size: look.sized ? MARK_SIZE.MENU_PHOTO : undefined,
      };
    case MENU_ICON.EMOJI:
      return {
        kind: MENU_ICON.EMOJI,
        emoji: look.emoji,
        size: MARK_SIZE.MENU_PHOTO,
        disc: look.disc,
      };
    case MENU_ICON.PHOTO:
      return {
        kind: MENU_ICON.PHOTO,
        photo: look.photo,
        size: MARK_SIZE.MENU_PHOTO,
        corner: look.corner,
      };
    case MENU_ICON.GLYPH:
      return glyphIcon(
        look.glyph,
        lookInk(look, inks),
        choice.detail === undefined ? look.under : undefined,
      );
  }
}

function heard(item: RowAction | MenuChoice, path: readonly string[]): string {
  return item.heard ?? [...path, item.label].join(": ");
}

function actNode(
  action: RowAction,
  ink: string,
  roled: boolean,
  path: readonly string[] = [],
): MenuNode {
  const destructive = roled && action.tone === ROW_ACTION_TONE.DESTRUCTIVE;

  return {
    kind: MENU_NODE.ACT,
    label: action.label,
    detail: action.detail,
    icon: action.symbol === undefined ? undefined : glyphIcon(action.symbol),
    destructive,
    disabled: action.disabled === true,
    tint: destructive ? undefined : ink,
    heard: heard(action, path),
  };
}

function choiceNode(choice: MenuChoice, inks: MenuInks, path: readonly string[]): MenuNode {
  return {
    kind: MENU_NODE.CHOICE,
    label: choice.label,
    detail: saysUnder(choice) ? choice.detail : undefined,
    icon: choiceIcon(choice, inks),
    on: choice.on,
    heard: heard(choice, path),
  };
}

function submenuNode(
  submenu: RowSubmenu,
  inks: MenuInks,
  ink: string,
  path: readonly string[] = [],
  rowed = false,
): MenuNode {
  const within = [...path, submenu.label];

  return {
    kind: MENU_NODE.MENU,
    label: submenu.label,
    look: rowed && isQuickRow(submenu) ? SUBMENU_LOOK.QUICK_ROW : undefined,
    icon:
      submenu.picture === undefined
        ? glyphIcon(submenu.symbol)
        : { kind: MENU_ICON.MARK, asset: submenu.picture },
    tint: ink,
    nodes: [
      ...submenu.choices.map((choice) => choiceNode(choice, inks, within)),
      ...(submenu.submenus ?? []).map((inner) => submenuNode(inner, inks, ink, within)),
      ...(submenu.actions ?? []).map((action) => actNode(action, inks.act, true, within)),
    ],
  };
}

function isQuickRow(piece: MenuItem): boolean {
  return isSubmenu(piece) && piece.look === SUBMENU_LOOK.QUICK_ROW;
}

export function filledGroups(groups: readonly MenuGroup[]): readonly MenuGroup[] {
  const filled = groups.filter((group) => group.length > 0);
  const leads = (group: MenuGroup) => group.every(isQuickRow);

  return [...filled.filter(leads), ...filled.filter((group) => !leads(group))];
}

export function menuTree(
  groups: readonly MenuGroup[],
  inks: MenuInks,
): readonly (readonly MenuNode[])[] {
  return filledGroups(groups).map((group) =>
    group.map((item) => {
      if (isSubmenu(item)) return submenuNode(item, inks, inks.act, [], true);

      return isChoice(item) ? choiceNode(item, inks, []) : actNode(item, inks.act, true);
    }),
  );
}

export function swipesInFull(swipes: readonly RowSwipe[]): boolean {
  const first = swipes[0];

  return first !== undefined && !isSubmenu(first) && !ASKS_FIRST.has(first.tone);
}

export function swipeTree(
  swipes: readonly RowSwipe[],
  fill: (tone: RowActionTone) => string,
  inks: MenuInks,
): SwipeEdgeTree {
  return {
    full: swipesInFull(swipes),
    nodes: swipes.map((swipe) => {
      const ink = fill(swipe.tone ?? ROW_ACTION_TONE.NEUTRAL);

      return isSubmenu(swipe) ? submenuNode(swipe, inks, ink) : actNode(swipe, ink, false);
    }),
  };
}

function itemPressAt(items: MenuGroup, path: readonly number[]): (() => void) | undefined {
  const [at, ...rest] = path;
  const item = at === undefined ? undefined : items[at];

  if (item === undefined) return undefined;

  if ("choices" in item)
    return rest.length === 0 ? undefined : itemPressAt(submenuItems(item), rest);

  return rest.length === 0 ? item.onPress : undefined;
}

export function pressAt(
  lists: readonly MenuGroup[],
  path: readonly number[],
): (() => void) | undefined {
  const [list, ...rest] = path;
  const items = list === undefined ? undefined : lists[list];

  return items === undefined ? undefined : itemPressAt(items, rest);
}

export function menuPressAt(
  groups: readonly MenuGroup[],
  path: readonly number[],
): (() => void) | undefined {
  return pressAt(filledGroups(groups), path);
}

export interface HeardAct {
  readonly name: string;
  readonly onPress: () => void;
}

export function heardActs(groups: readonly LongPressGroup[]): readonly HeardAct[] {
  const named = new Map<string, HeardAct>();

  const hear = (items: MenuGroup, path: readonly string[]) => {
    for (const item of items) {
      if ("choices" in item) {
        hear(submenuItems(item), [...path, item.label]);
        continue;
      }

      const name = heard(item, path);

      if ("disabled" in item && item.disabled === true) continue;

      if (!named.has(name)) named.set(name, { name, onPress: item.onPress });
    }
  };

  for (const group of filledGroups(groups)) hear(group, []);

  return [...named.values()];
}
