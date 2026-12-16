// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { COMMENTS_COLUMN, useCommentsColumn } from "./comments-column.js";

afterEach(() => {
  document.body.innerHTML = "";
  window.localStorage.clear();
});

function mount(room: ShellRoom) {
  const column: { open: boolean; toggle: () => void }[] = [];

  function Probe(): null {
    const [open, change] = useCommentsColumn(COMMENTS_COLUMN.PAGE);
    column[0] = { open, toggle: () => change((was) => !was) };

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(createElement(ShellRoomContext.Provider, { value: room }, createElement(Probe))),
  );

  return {
    open: () => column[0]?.open,
    toggle: () => act(() => column[0]?.toggle()),
    close: () => act(() => root.unmount()),
  };
}

test("A column left open opens on the next page, and closing it closes the one after", () => {
  const first = mount(SHELL_ROOM.WIDE);
  expect(first.open()).toBe(false);
  first.toggle();
  first.close();

  const second = mount(SHELL_ROOM.WIDE);
  expect(second.open()).toBe(true);
  second.toggle();
  second.close();

  expect(mount(SHELL_ROOM.WIDE).open()).toBe(false);
});

test("A narrow room starts with the page, and its toggles leave the remembered choice alone", () => {
  const wide = mount(SHELL_ROOM.WIDE);
  wide.toggle();
  wide.close();

  const narrow = mount(SHELL_ROOM.NARROW);
  expect(narrow.open()).toBe(false);
  narrow.toggle();
  expect(narrow.open()).toBe(true);
  narrow.close();

  expect(mount(SHELL_ROOM.WIDE).open()).toBe(true);
});

test("A column asked open opens over a closed choice, and closing it keeps the choice closed", () => {
  const column: { open: boolean; toggle: () => void }[] = [];

  function Probe(): null {
    const [open, change] = useCommentsColumn(COMMENTS_COLUMN.MEDIA, true);
    column[0] = { open, toggle: () => change((was) => !was) };

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      createElement(ShellRoomContext.Provider, { value: SHELL_ROOM.WIDE }, createElement(Probe)),
    ),
  );

  expect(column[0]?.open).toBe(true);
  act(() => column[0]?.toggle());
  expect(column[0]?.open).toBe(false);
  act(() => root.unmount());

  const next = mount(SHELL_ROOM.WIDE);
  expect(next.open()).toBe(false);
});
