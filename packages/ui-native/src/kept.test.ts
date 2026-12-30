import { act, createElement, useMemo } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GLYPH } from "./glyph.js";
import { keptDrawing, useKept } from "./kept.js";
import { type LongPressGroup, menuTree, ROW_ACTION_TONE } from "./row-menu-model.js";

const INKS = { act: "gray", tone: () => "red", section: () => "blue" };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function menu(label: string, on: boolean): readonly LongPressGroup[] {
  return [
    [{ label, tone: ROW_ACTION_TONE.NEUTRAL, onPress: () => undefined }],
    [
      {
        label: "Status",
        symbol: GLYPH.OPEN,
        choices: [{ label: "Done", on, onPress: () => undefined }],
      },
    ],
  ];
}

it("draws a menu again only when what it shows changes, not its handlers", () => {
  const draw = vi.fn((groups: readonly LongPressGroup[]) => JSON.stringify(menuTree(groups, INKS)));

  function Menu({ groups }: { readonly groups: readonly LongPressGroup[] }) {
    const drawing = useKept(groups, keptDrawing);

    return useMemo(() => draw(drawing), [drawing]);
  }

  let drawn: ReactTestRenderer | undefined;

  const show = (groups: readonly LongPressGroup[]) => {
    act(() => {
      if (drawn === undefined) drawn = create(createElement(Menu, { groups }));
      else drawn.update(createElement(Menu, { groups }));
    });

    expect(drawn?.toJSON()).toBe(JSON.stringify(menuTree(groups, INKS)));
  };

  show(menu("Open", false));
  show(menu("Open", false));
  expect(draw).toHaveBeenCalledTimes(1);

  show(menu("Rename", false));
  expect(draw).toHaveBeenCalledTimes(2);

  show(menu("Rename", true));
  expect(draw).toHaveBeenCalledTimes(3);

  show(menu("Rename", true).slice(0, 1));
  expect(draw).toHaveBeenCalledTimes(4);
});

it("draws again when a field or a handler comes or goes", () => {
  type Act = { readonly label?: string; readonly detail?: string; readonly onPress?: () => void };

  const pairs: readonly (readonly [Act, Act])[] = [
    [{ label: "Open" }, { label: "Open", detail: "Now" }],
    [{ label: "Open" }, { detail: "Open" }],
    [{ label: "Open", onPress: () => undefined }, { label: "Open" }],
  ];

  for (const [held, built] of pairs) {
    expect(keptDrawing(held, built)).toBe(built);
    expect(keptDrawing(built, held)).toBe(held);
  }
});
