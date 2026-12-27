import { describe, expect, it } from "vitest";
import {
  APP_COMMAND,
  APP_SHORTCUTS,
  COMMAND_KEY,
  IN_CONTEXT_KEY,
  inContextKeys,
  installBrowserChords,
  installCommandKey,
  shortcutMatches,
  shownShortcutGroups,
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
});

describe("IN_CONTEXT_KEY.DICTATE", () => {
  const listed = () =>
    shownShortcutGroups([]).some((group) => group.keys.includes(IN_CONTEXT_KEY.DICTATE));

  it("is ⌃⇧V on a Mac, never ⇧⌘V, which pastes as plain text", () => {
    const keys = inContextKeys(IN_CONTEXT_KEY.DICTATE);

    expect(listed()).toBe(true);
    expect(keys?.glyphs).toEqual(["⌃", "⇧", "V"]);
    expect(keys?.aria).toBe("Control+Shift+V");
    expect(keys?.matches(press("KeyV", { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(keys?.matches(press("KeyV", { metaKey: true, shiftKey: true }))).toBe(false);
    expect(keys?.matches(press("KeyV", { ctrlKey: true }))).toBe(false);
  });

  it("has no key on Windows or Linux, where Ctrl+Shift+V pastes as plain text", () => {
    const restore = installCommandKey(COMMAND_KEY.CONTROL);

    try {
      expect(listed()).toBe(false);
      expect(inContextKeys(IN_CONTEXT_KEY.DICTATE)).toBeUndefined();
    } finally {
      restore();
    }
  });
});
