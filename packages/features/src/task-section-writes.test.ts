import assert from "node:assert/strict";
import { describe, expect, it } from "vitest";
import {
  TASK_SECTION_BOUNDS,
  TASK_SECTION_ICON_KIND,
  TASK_SECTION_WRITE,
  type TaskSections,
} from "./task-section-wire.js";
import { applySectionWrite } from "./task-section-writes.js";

const WORKSPACE = "00000000-0000-4000-8000-000000000001";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const holding = (count: number): TaskSections => ({
  sections: Array.from({ length: count }, (_, n) => ({
    id: uuid(n + 100),
    workspaceId: WORKSPACE,
    title: `Section ${n}`,
    createdAt: 0,
  })),
  entries: [],
  agentEntries: [],
});

const create = (id: string) => ({
  kind: TASK_SECTION_WRITE.CREATE,
  id,
  workspaceId: WORKSPACE,
  title: "New",
});

describe("applySectionWrite", () => {
  it("draws a create under the bound and none at it", () => {
    const under = holding(TASK_SECTION_BOUNDS.MAX_SECTIONS - 1);
    const full = holding(TASK_SECTION_BOUNDS.MAX_SECTIONS);

    assert.equal(
      applySectionWrite(under, create(uuid(1)), 1).sections.length,
      full.sections.length,
    );
    assert.equal(applySectionWrite(full, create(uuid(1)), 1), full);
  });
  it("keeps a section's icon on an edit that names none, and clears it on one that names null", () => {
    const icon = { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "🚀" };
    const section = { id: uuid(1), workspaceId: WORKSPACE, title: "Later", createdAt: 0 };
    const state = { ...holding(0), sections: [{ ...section, icon }] };
    const edit = { kind: TASK_SECTION_WRITE.EDIT, id: section.id, title: "Renamed" };

    expect(applySectionWrite(state, edit, 1).sections).toEqual([
      { ...section, title: "Renamed", icon },
    ]);
    expect(applySectionWrite(state, { ...edit, icon: null }, 1).sections).toEqual([
      { ...section, title: "Renamed" },
    ]);
  });
});
