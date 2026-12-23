import assert from "node:assert/strict";
import { Schema as EffectSchema } from "effect";
import { describe, expect, it } from "vitest";
import {
  TASK_SECTION_GLYPH,
  TASK_SECTION_ICON_COLOR,
  TASK_SECTION_ICON_KIND,
  taskSectionIconSchema,
  taskSectionSchema,
} from "./task-section-wire.js";

const isIcon = EffectSchema.is(taskSectionIconSchema);

const glyph = (name: string, color?: string) => ({
  kind: TASK_SECTION_ICON_KIND.GLYPH,
  glyph: name,
  ...(color === undefined ? undefined : { color }),
});

describe("taskSectionIconSchema", () => {
  it("takes every glyph a section could wear before, with no color", () => {
    for (const name of Object.values(TASK_SECTION_GLYPH)) assert.ok(isIcon(glyph(name)), name);
  });

  it("takes any kebab-case glyph name, in a color of the palette", () => {
    assert.ok(isIcon(glyph("arrow-down-wide-narrow", TASK_SECTION_ICON_COLOR.TEAL)));
    assert.ok(isIcon(glyph("grid2x2", TASK_SECTION_ICON_COLOR.PINK)));
  });

  it("refuses a glyph name spelled other than kebab-case, or past its bound", () => {
    for (const name of ["", "FlaskConical", "flask conical", "-flask", "flask--conical", "a/b"]) {
      assert.equal(isIcon(glyph(name)), false, name);
    }

    assert.equal(isIcon(glyph("a".repeat(65))), false);
  });

  it("refuses a color off the palette", () => {
    assert.equal(isIcon(glyph("rocket", "#ff0000")), false);
  });
});

describe("taskSectionSchema", () => {
  it("reads a glyph's color a newer service added as none, rather than failing the section", () => {
    const section = {
      id: "0b9e8c1e-4a35-4d8e-9a59-0f6d8e2b7c11",
      workspaceId: "workspace-1",
      title: "Later",
      icon: glyph("rocket", "gray"),
      createdAt: 1_700_000_000_000,
    };

    const read = EffectSchema.decodeUnknownSync(taskSectionSchema)(section);
    assert.deepEqual(read.icon, glyph("rocket"));
  });
  it("reads an icon of a kind a newer service added as none, rather than failing the section", () => {
    const read = EffectSchema.decodeUnknownSync(taskSectionSchema)({
      id: "0b9e8c1e-4a35-4d8e-9a59-0f6d8e2b7c11",
      workspaceId: "workspace-1",
      title: "Later",
      icon: { kind: "image", url: "https://example.com/icon.png" },
      createdAt: 1_700_000_000_000,
    });

    expect(read).not.toHaveProperty("icon");
  });
});
