// @vitest-environment jsdom

import { CODE_ROW } from "@repo/features/code-fence";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { SetupChangeCard } from "./setup-change-card.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const roots: Root[] = [];

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function drawn(copied: string | undefined): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(SetupChangeCard, {
        glyph: null,
        title: "Setup script",
        code: "pnpm build",
        rows: [CODE_ROW.REMOVED],
        copied,
        onSettings: () => {},
        copy: async () => {},
      }),
    ),
  );

  return host;
}

test("offers no copy when the card has nothing to copy, though it shows removed lines", () => {
  expect(drawn(undefined).querySelector('[aria-label="Copy code"]')).toBeNull();
});
