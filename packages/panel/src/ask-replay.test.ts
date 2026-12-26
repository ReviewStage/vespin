// @vitest-environment jsdom

import { MenuNoteRow } from "@repo/ui";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { AppAsk } from "./app-ask.js";
import { CommandAsk } from "./command-ask.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const ASK = {
  open: true,
  onAllowOnce: () => undefined,
  onAllowAlways: () => undefined,
  onDeny: () => undefined,
  expiresAt: Date.parse("2100-01-01T00:00:00Z"),
  noteMaxLength: 100,
  machineName: "Ada's Mac",
};

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function recorded(drawn: ReactElement): string {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(drawn));
  expect(document.body.textContent).toContain("Ada");

  for (const masked of document.querySelectorAll(`.${REPLAY_PRIVATE}`)) masked.remove();

  return document.body.textContent;
}

test("an ask to run a command masks the machine's name in session replay", () => {
  const words = recorded(
    createElement(CommandAsk, { ...ASK, command: "ls", copy: () => Promise.resolve() }),
  );

  expect(words).toContain("Just this once");
  expect(words).not.toContain("Ada");
});

test("an ask to use an app masks the machine's name in session replay", () => {
  const words = recorded(createElement(AppAsk, { ...ASK, app: { name: "Notes" } }));

  expect(words).toContain("Let agents use Notes?");
  expect(words).not.toContain("Ada");
});

test("a menu's note masks the people it names in session replay", () => {
  const words = recorded(
    createElement(MenuNoteRow, {
      glyph: null,
      label: "GitHub",
      end: { words: "Ask Ada to connect GitHub" },
    }),
  );

  expect(words).toBe("GitHub");
});
