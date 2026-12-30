import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  TASK_SECTION_GLYPH,
  TASK_SECTION_ICON_COLOR,
  TASK_SECTION_ICON_KIND,
} from "@repo/features/task-section-wire";
import { describe, expect, it, test, vi } from "vitest";
import { GLYPH, runActionGlyph } from "./glyph.js";
import {
  CHOICE_MARK,
  choiceLook,
  heardActs,
  MENU_ICON,
  MENU_NODE,
  markLook,
  menuPressAt,
  menuTree,
  pickedLook,
  ROW_ACTION_TONE,
  runActionLead,
  saysUnder,
} from "./row-menu-model.js";
import { LUCIDE_SYMBOL } from "./tokens/lucide-symbols.js";

describe("saysUnder", () => {
  it("keeps detail under a sized harness mark and emoji", () => {
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.HARNESS, provider: MODEL_PROVIDER.ANTHROPIC } }),
    ).toBe(true);
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.HARNESS, provider: MODEL_PROVIDER.OPENAI } }),
    ).toBe(true);
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.HARNESS, provider: MODEL_PROVIDER.GOOGLE } }),
    ).toBe(true);
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.HARNESS, provider: MODEL_PROVIDER.CURSOR } }),
    ).toBe(true);
    expect(saysUnder({ mark: { kind: CHOICE_MARK.EMOJI, emoji: "🚀" } })).toBe(true);
  });

  it("drops detail under unsized marks", () => {
    expect(
      saysUnder({ mark: { kind: CHOICE_MARK.INTEGRATION, provider: INTEGRATION_PROVIDER.GITHUB } }),
    ).toBe(false);
  });
});

describe("pickedLook", () => {
  it("sizes a picked integration's logo, so it can't fill its row", () => {
    const slack = markLook({
      kind: CHOICE_MARK.INTEGRATION,
      provider: INTEGRATION_PROVIDER.SLACK,
    });

    expect(pickedLook(slack)).toMatchObject({ kind: MENU_ICON.MARK, sized: true });
  });
});

describe("runActionGlyph", () => {
  test("falls back to the play glyph when no icon or an emoji or unknown glyph is set", () => {
    expect(runActionGlyph(undefined)).toBe(GLYPH.RUN);
    expect(runActionGlyph({ kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "🚀" })).toBe(GLYPH.RUN);
    expect(
      runActionGlyph({ kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: "not-a-lucide-glyph" }),
    ).toBe(GLYPH.RUN);
  });

  test("resolves suggested section glyphs and general Lucide catalog glyphs", () => {
    expect(
      runActionGlyph({ kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: TASK_SECTION_GLYPH.FLASK }),
    ).toBe(LUCIDE_SYMBOL.FLASK_CONICAL);
    expect(
      runActionGlyph({ kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: TASK_SECTION_GLYPH.ROCKET }),
    ).toBe(LUCIDE_SYMBOL.ROCKET);
    expect(runActionGlyph({ kind: TASK_SECTION_ICON_KIND.GLYPH, glyph: "database" })).toBe(
      "Database",
    );
  });
});

describe("runActionLead", () => {
  test("uses the play glyph in default ink when no icon is configured", () => {
    const lead = runActionLead(undefined);

    expect(lead).toEqual({ symbol: GLYPH.RUN });
    expect(choiceLook(lead)).toEqual({ kind: MENU_ICON.GLYPH, glyph: GLYPH.RUN });
  });

  test("preserves a glyph's icon and color in choiceLook", () => {
    const lead = runActionLead({
      kind: TASK_SECTION_ICON_KIND.GLYPH,
      glyph: TASK_SECTION_GLYPH.FLASK,
      color: TASK_SECTION_ICON_COLOR.GREEN,
    });

    expect(lead).toEqual({
      mark: {
        kind: CHOICE_MARK.SECTION_GLYPH,
        glyph: LUCIDE_SYMBOL.FLASK_CONICAL,
        color: TASK_SECTION_ICON_COLOR.GREEN,
      },
    });
    expect(choiceLook(lead)).toEqual({
      kind: MENU_ICON.GLYPH,
      glyph: LUCIDE_SYMBOL.FLASK_CONICAL,
      section: TASK_SECTION_ICON_COLOR.GREEN,
    });
  });

  test("renders an uncolored or unknown-color glyph in default menu ink", () => {
    const uncolored = runActionLead({
      kind: TASK_SECTION_ICON_KIND.GLYPH,
      glyph: "database",
    });

    expect(uncolored).toEqual({ symbol: "Database" });
    expect(choiceLook(uncolored)).toEqual({ kind: MENU_ICON.GLYPH, glyph: "Database" });

    const futureColor = runActionLead({
      kind: TASK_SECTION_ICON_KIND.GLYPH,
      glyph: "database",
      color: "chartreuse",
    });

    expect(futureColor).toEqual({ symbol: "Database" });
    expect(choiceLook(futureColor)).toEqual({ kind: MENU_ICON.GLYPH, glyph: "Database" });
  });

  test("renders an emoji run action as an emoji mark and keeps its subtitle", () => {
    const lead = runActionLead({ kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "🚀" });

    expect(lead).toEqual({ mark: { kind: CHOICE_MARK.EMOJI, emoji: "🚀" } });
    expect(choiceLook(lead)).toEqual({ kind: MENU_ICON.EMOJI, emoji: "🚀" });
    expect(saysUnder(lead)).toBe(true);
  });
});

describe("menuTree", () => {
  it("draws a choice beside an act in one group, and presses each by its place", () => {
    const sort = vi.fn();
    const archive = vi.fn();

    const groups = [
      [
        { label: "Newest", on: true, onPress: sort },
        { label: "Archive", tone: ROW_ACTION_TONE.NEUTRAL, onPress: archive },
      ],
    ];

    const inks = { act: "ink", tone: () => "ink", section: () => "ink" };

    expect(menuTree(groups, inks)).toMatchObject([
      [
        { kind: MENU_NODE.CHOICE, label: "Newest", on: true },
        { kind: MENU_NODE.ACT, label: "Archive" },
      ],
    ]);

    menuPressAt(groups, [0, 0])?.();
    expect(sort).toHaveBeenCalledOnce();
    expect(archive).not.toHaveBeenCalled();
  });
});

describe("heardActs", () => {
  it("names a submenu's acts by their path, and leaves out what is disabled or named twice", () => {
    const first = vi.fn();
    const act = { tone: ROW_ACTION_TONE.NEUTRAL, onPress: vi.fn() };

    const acts = heardActs([
      [
        { ...act, label: "Rename", onPress: first },
        { ...act, label: "Rename" },
        { ...act, label: "Delete", disabled: true },
      ],
      [
        {
          label: "Move",
          symbol: GLYPH.ADD,
          choices: [{ label: "Home", on: false, onPress: vi.fn() }],
        },
      ],
    ]);

    expect(acts.map(({ name }) => name)).toEqual(["Rename", "Move: Home"]);
    acts[0]?.onPress();
    expect(first).toHaveBeenCalledOnce();
  });
});
