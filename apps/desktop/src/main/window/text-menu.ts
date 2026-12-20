import {
  type ContextMenuParams,
  Menu,
  type MenuItemConstructorOptions,
  type WebContents,
} from "electron";

const TEXT_MENU_WORDS = {
  COPY_IMAGE: "Copy Image",
  LOOK_UP: "Look Up",
} as const;

const SUGGESTIONS_SHOWN = 5;

const LOOKED_UP_CHARS = 24;

const SEPARATOR: MenuItemConstructorOptions = { type: "separator" };

export interface TextMenuDoors {
  readonly copyImage: () => void;
  readonly lookUp: () => void;
  readonly replace: (word: string) => void;
}

type TextMenuParams = Pick<
  ContextMenuParams,
  | "isEditable"
  | "selectionText"
  | "misspelledWord"
  | "dictionarySuggestions"
  | "mediaType"
  | "hasImageContents"
  | "editFlags"
>;

function lookedUp(selection: string): string {
  const words = selection.trim().replace(/\s+/gu, " ");

  return words.length <= LOOKED_UP_CHARS ? words : `${words.slice(0, LOOKED_UP_CHARS - 1)}…`;
}

function spellingItems(params: TextMenuParams, doors: TextMenuDoors): MenuItemConstructorOptions[] {
  if (!params.isEditable || params.misspelledWord === "") return [];

  return params.dictionarySuggestions
    .slice(0, SUGGESTIONS_SHOWN)
    .map((word) => ({ label: word, click: () => doors.replace(word) }));
}

function editItems(params: TextMenuParams): MenuItemConstructorOptions[] {
  const { editFlags } = params;

  return [
    { role: "cut", enabled: editFlags.canCut },
    { role: "copy", enabled: editFlags.canCopy },
    { role: "paste", enabled: editFlags.canPaste },
    SEPARATOR,
    { role: "selectAll", enabled: editFlags.canSelectAll },
  ];
}

function selectionItems(
  params: TextMenuParams,
  doors: TextMenuDoors,
  platform: NodeJS.Platform,
): MenuItemConstructorOptions[] {
  if (params.selectionText.trim() === "") return [];
  const copy: MenuItemConstructorOptions = { role: "copy" };

  if (platform !== "darwin") return [copy];

  return [
    {
      label: `${TEXT_MENU_WORDS.LOOK_UP} “${lookedUp(params.selectionText)}”`,
      click: doors.lookUp,
    },
    SEPARATOR,
    copy,
  ];
}

function imageItems(params: TextMenuParams, doors: TextMenuDoors): MenuItemConstructorOptions[] {
  if (params.mediaType !== "image" || !params.hasImageContents) return [];

  return [{ label: TEXT_MENU_WORDS.COPY_IMAGE, click: doors.copyImage }];
}

export function textMenuOf(
  params: TextMenuParams,
  doors: TextMenuDoors,
  platform: NodeJS.Platform,
): MenuItemConstructorOptions[] {
  const groups = [
    spellingItems(params, doors),
    params.isEditable ? editItems(params) : selectionItems(params, doors, platform),
    params.isEditable ? [] : imageItems(params, doors),
  ].filter((group) => group.length > 0);

  return groups.flatMap((group, index) => (index === 0 ? group : [SEPARATOR, ...group]));
}

export function offerTextMenu(page: WebContents): void {
  page.on("context-menu", (_event, params) => {
    const template = textMenuOf(
      params,
      {
        copyImage: () => page.copyImageAt(params.x, params.y),
        lookUp: () => page.showDefinitionForSelection(),
        replace: (word) => page.replaceMisspelling(word),
      },
      process.platform,
    );

    if (template.length === 0) return;
    Menu.buildFromTemplate(template).popup();
  });
}
