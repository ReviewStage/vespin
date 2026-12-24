// @vitest-environment jsdom

import { AGENT_STATUS } from "@repo/features/agent-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { TURN_STATUS } from "@repo/wire";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { AgentGlyph, ManagerGlyph } from "./tab-look.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

const FACE = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.ORANGE } as const;

const WORKING = { face: FACE, status: AGENT_STATUS.RUNNING } as const;

function workingLabels(glyph: ReactElement): readonly string[] {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  act(() => root.render(glyph));

  return [...container.querySelectorAll('[role="img"]')].map(
    (drawn) => drawn.getAttribute("aria-label") ?? "",
  );
}

test("a working Manager's face stays at rest unless its place asks to show the work", () => {
  expect(workingLabels(createElement(ManagerGlyph, WORKING))).toEqual([]);
  expect(workingLabels(createElement(ManagerGlyph, { ...WORKING, showsWork: true }))).toEqual([
    "Working",
  ]);
});

test("an agent whose turn is held for its offline Mac or its usage limit shows no work", () => {
  const turn = {
    id: "5d9f3b7c-2e4a-4f6b-8c8d-3e5f7a9b1c2d",
    queuedAt: 0,
    status: TURN_STATUS.QUEUED,
  } as const;

  const drawn = (held: typeof turn & { waitsOnDevice?: true; waitsUntil?: number }) =>
    workingLabels(
      createElement(AgentGlyph, {
        agent: { model: "anthropic/claude-opus-5.6", status: AGENT_STATUS.RUNNING, turn: held },
      }),
    );

  expect(drawn(turn)).toEqual(["Working"]);
  expect(drawn({ ...turn, waitsOnDevice: true })).toEqual([]);
  expect(drawn({ ...turn, waitsUntil: 60_000 })).toEqual([]);
});
