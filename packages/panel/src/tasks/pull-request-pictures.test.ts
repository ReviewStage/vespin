// @vitest-environment jsdom

import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { EntryPictures, usePictureDrawer } from "./pull-request-pictures.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const SCOPE = { agentId: "agent-1" };

const PICTURES = ["before", "after"].map(
  (name) => `https://raw.githubusercontent.com/acme/app/main/${name}.png`,
);

const NOTHING_WRITTEN = { width: undefined, height: undefined, align: undefined };

function Drawn(): React.ReactNode {
  const draw = usePictureDrawer(SCOPE);

  return PICTURES.map((src) =>
    createElement("div", { key: src }, draw(src, src, false, NOTHING_WRITTEN)),
  );
}

test("a pressed picture opens in the viewer", async () => {
  fakeActPort({
    [ACT_KIND.AGENTS_GITHUB_IMAGE]: ({ src }) =>
      Promise.resolve({ contentType: "image/png", base64: btoa(src) }),
  });

  const html = PICTURES.map((src) => `<p><img src="${src}" alt="Shot"></p>`).join("");
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() =>
    root.render(
      withQueryClient(createElement(EntryPictures, { html, children: createElement(Drawn) })),
    ),
  );

  await settle();
  act(() => container.querySelectorAll<HTMLElement>("button")[1]?.click());

  await vi.dynamicImportSettled();
  await settle();

  const viewer = document.querySelector(".attachment-viewer");
  expect(
    viewer?.querySelector(`img[src="data:image/png;base64,${btoa(PICTURES[1] ?? "")}"]`),
  ).not.toBeNull();
  act(() => root.unmount());
});
