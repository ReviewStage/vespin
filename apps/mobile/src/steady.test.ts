import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { useSteady } from "./steady.js";

interface Menu {
  readonly label: string;
  readonly actions: readonly { readonly label: string; readonly onPress: () => void }[];
}

it("keeps a menu while what it draws stands, and presses its newest handler", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const drawn: Menu[] = [];
  const pressed: string[] = [];

  const menuOf = (label: string, turn: string): Menu => ({
    label,
    actions: [{ label: "Stop", onPress: () => pressed.push(turn) }],
  });

  function Bar({ menu }: { readonly menu: Menu }) {
    drawn.push(useSteady(menu));

    return null;
  }

  const bar = await act(async () => create(createElement(Bar, { menu: menuOf("Agent", "first") })));

  const first = drawn.at(-1);

  await act(async () => bar.update(createElement(Bar, { menu: menuOf("Agent", "second") })));
  expect(drawn.at(-1)).toBe(first);
  first?.actions[0]?.onPress();
  expect(pressed).toEqual(["second"]);

  await act(async () => bar.update(createElement(Bar, { menu: menuOf("Renamed", "third") })));
  expect(drawn.at(-1)).not.toBe(first);
  expect(drawn.at(-1)?.label).toBe("Renamed");
  drawn.at(-1)?.actions[0]?.onPress();
  first?.actions[0]?.onPress();
  expect(pressed).toEqual(["second", "third", "second"]);
});
