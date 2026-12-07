import { describe, expect, it } from "vitest";
import { workspaceIndexFor } from "./shortcuts.js";

const press = (code: string, modifiers: { metaKey?: boolean; ctrlKey?: boolean }) => ({
  key: code.replace("Digit", ""),
  code,
  altKey: false,
  shiftKey: false,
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
