import type { ContextMenuParams } from "electron";
import { expect, test } from "vitest";
import { textMenuOf } from "./text-menu";

const NO_EDITS: ContextMenuParams["editFlags"] = {
  canUndo: false,
  canRedo: false,
  canCut: false,
  canCopy: false,
  canPaste: false,
  canDelete: false,
  canSelectAll: false,
  canEditRichly: false,
};

const PLAIN: Parameters<typeof textMenuOf>[0] = {
  isEditable: false,
  selectionText: "",
  misspelledWord: "",
  dictionarySuggestions: [],
  mediaType: "none",
  hasImageContents: false,
  editFlags: NO_EDITS,
};

const DOORS = { copyImage: () => {}, lookUp: () => {}, replace: () => {} };

function shown(params: Partial<Parameters<typeof textMenuOf>[0]>, platform: NodeJS.Platform) {
  return textMenuOf({ ...PLAIN, ...params }, DOORS, platform).map(
    (item) => item.role ?? item.label ?? item.type,
  );
}

test("a right-click on selected words offers Copy, and Look Up on a Mac", () => {
  expect(shown({ selectionText: "the plan" }, "linux")).toEqual(["copy"]);
  expect(shown({ selectionText: "the plan" }, "darwin")).toEqual([
    "Look Up “the plan”",
    "separator",
    "copy",
  ]);
});

test("a right-click on nothing selected, editable, or pictured offers no menu", () => {
  expect(shown({}, "darwin")).toEqual([]);
});

test("a right-click in a field offers its edits, after its spelling suggestions", () => {
  expect(
    shown(
      {
        isEditable: true,
        misspelledWord: "palan",
        dictionarySuggestions: ["plan", "plane"],
        editFlags: { ...NO_EDITS, canCopy: true, canPaste: true },
      },
      "darwin",
    ),
  ).toEqual(["plan", "plane", "separator", "cut", "copy", "paste", "separator", "selectAll"]);
});

test("a right-click on a picture offers Copy Image", () => {
  expect(shown({ mediaType: "image", hasImageContents: true }, "darwin")).toEqual(["Copy Image"]);
});
