// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { askChiefComposer, useChiefAsks } from "./chief-composer.js";

/**
 * chief-composer.test.ts -- an ask for the Chief of Staff's box as the chat's
 * page hears it: one made by the move that mounts the page, as ⌘N's or
 * Create with an agent's, is heard as the page stands, so a chat that reopens
 * on another of its tabs turns to its messages.
 */

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function Page({ heard }: { heard: () => void }): null {
  useChiefAsks(heard, true);

  return null;
}

test("an ask made before the Chief of Staff's page mounts is heard once the page stands", () => {
  let heard = 0;
  askChiefComposer();

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() =>
    root.render(
      createElement(Page, {
        heard: () => {
          heard += 1;
        },
      }),
    ),
  );

  assert.equal(heard, 1);
});
