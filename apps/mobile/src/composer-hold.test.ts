import { ComposerHoldProvider, useComposerHold, useHeldWhile } from "@repo/ui-native/composer-hold";
import { act, createElement, useState } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";

it("keeps a composer's popover mounted when its field loses focus, and folds the composer once it closes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let mounts = 0;
  let layout = "";

  function Popover({ open }: { open: boolean }) {
    useState(() => (mounts += 1));
    useComposerHold(open);

    return null;
  }

  function Composer({ focused, open }: { focused: boolean; open: boolean }) {
    const [held, setHeld] = useState(false);
    layout = useHeldWhile(focused ? "two rows" : "one row", held);

    return createElement(
      ComposerHoldProvider,
      { value: setHeld },
      createElement(layout === "two rows" ? "rows" : "row", null, createElement(Popover, { open })),
    );
  }

  const show = (props: { focused: boolean; open: boolean }) => createElement(Composer, props);
  const root = await act(async () => create(show({ focused: true, open: false })));
  await act(async () => root.update(show({ focused: true, open: true })));
  await act(async () => root.update(show({ focused: false, open: true })));
  expect({ layout, mounts }).toEqual({ layout: "two rows", mounts: 1 });

  await act(async () => root.update(show({ focused: false, open: false })));
  expect(layout).toBe("one row");
  await act(async () => root.unmount());
});
