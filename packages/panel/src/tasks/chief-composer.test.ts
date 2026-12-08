// @vitest-environment jsdom

import assert from "node:assert/strict";
import { KeptPane } from "@repo/ui";
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { prefetchAgentPlaces } from "../desktop/pages-on-demand.js";
import { askChiefComposer, useChiefAsks, useChiefComposerAsks } from "./chief-composer.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

beforeAll(() => prefetchAgentPlaces());

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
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

function Chief({ name, heard }: { name: string; heard: (name: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useChiefAsks(() => heard(name), true);
  useChiefComposerAsks(box, true);

  return createElement(
    "div",
    { ref: box },
    createElement("div", { className: "ProseMirror", contentEditable: true, "aria-label": name }),
  );
}

test("an ask reaches only the shown Chief of Staff, and a kept one hears it once revealed", () => {
  vi.spyOn(performance, "now").mockReturnValue(performance.now() + 60_000);
  const heard: string[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  const draw = (shown: "acme" | "globex" | "") =>
    act(() =>
      root.render(
        ["acme", "globex"].map((name) =>
          createElement(KeptPane, {
            key: name,
            shown: name === shown,
            children: createElement(Chief, { name, heard: (each) => heard.push(each) }),
          }),
        ),
      ),
    );

  draw("globex");
  act(() => askChiefComposer());

  assert.deepEqual(heard, ["globex"]);
  assert.equal(document.activeElement?.getAttribute("aria-label"), "globex");

  draw("");
  act(() => askChiefComposer());

  assert.deepEqual(heard, ["globex"]);

  draw("acme");

  assert.deepEqual(heard, ["globex", "acme"]);
  assert.equal(document.activeElement?.getAttribute("aria-label"), "acme");

  draw("globex");

  assert.deepEqual(heard, ["globex", "acme"]);
});

test("an ask made while the Chief of Staff's page is still downloading waits for its code", async () => {
  vi.resetModules();
  const landing = await import("../desktop/pages-on-demand.js");
  const asking = await import("./chief-composer.js");
  const now = vi.spyOn(performance, "now").mockReturnValue(0);
  let heard = 0;

  function Landed(): null {
    asking.useChiefAsks(() => {
      heard += 1;
    }, true);

    return null;
  }

  asking.askChiefComposer();
  now.mockReturnValue(60_000);
  await landing.prefetchAgentPlaces();

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(createElement(Landed)));

  await vi.waitFor(() => assert.equal(heard, 1));
});
