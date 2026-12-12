import { describe, expect, it } from "vitest";
import {
  APP_COMMAND,
  APP_SHORTCUT_GROUPS,
  APP_SHORTCUTS,
  installBrowserChords,
  shortcutMatches,
  workspaceIndexFor,
} from "./shortcuts.js";

const press = (
  code: string,
  modifiers: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean },
) => ({
  key: code.replace("Digit", "").replace("Key", "").toLowerCase(),
  code,
  altKey: modifiers.altKey ?? false,
  shiftKey: modifiers.shiftKey ?? false,
  metaKey: modifiers.metaKey ?? false,
  ctrlKey: modifiers.ctrlKey ?? false,
});

describe("workspaceIndexFor", () => {
  it("picks the workspace by its number under ⌘ and ignores ⌃ and a bare digit", () => {
    expect(workspaceIndexFor(press("Digit1", { metaKey: true }))).toBe(0);
    expect(workspaceIndexFor(press("Digit9", { metaKey: true }))).toBe(8);
    expect(workspaceIndexFor(press("Digit1", { ctrlKey: true }))).toBeUndefined();
    expect(workspaceIndexFor(press("Digit1", {}))).toBeUndefined();
  });
});

describe("APP_COMMAND.DRAFTS", () => {
  it("matches ⇧⌘D on desktop and ⌥⇧⌘D in the browser", () => {
    const chord = APP_SHORTCUTS[APP_COMMAND.DRAFTS].chord;

    expect(shortcutMatches(chord, press("KeyD", { metaKey: true, shiftKey: true }))).toBe(true);
    expect(
      shortcutMatches(chord, press("KeyD", { metaKey: true, altKey: true, shiftKey: true })),
    ).toBe(false);
    expect(shortcutMatches(chord, press("KeyD", { metaKey: true }))).toBe(false);

    const restore = installBrowserChords(true);

    try {
      expect(
        shortcutMatches(chord, press("KeyD", { metaKey: true, altKey: true, shiftKey: true })),
      ).toBe(true);
      expect(shortcutMatches(chord, press("KeyD", { metaKey: true, shiftKey: true }))).toBe(false);
    } finally {
      restore();
    }
  });

  it("is listed in APP_SHORTCUT_GROUPS alongside the other place shortcuts", () => {
    const listed = APP_SHORTCUT_GROUPS.flatMap((group) => group.commands);

    expect(listed).toContain(APP_COMMAND.DRAFTS);
  });
});
