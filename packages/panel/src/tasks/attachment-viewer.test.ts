// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { AttachmentViewer } from "./attachment-viewer.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const FILES = ["one.zip", "two.zip"].map((name) => ({
  name,
  mediaType: "application/zip",
  url: "data:application/zip;base64,UEs=",
}));

test("an arrow key a control in the viewer handled leaves the file where it is", () => {
  const walked: number[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const note = createElement("span", {
    id: "handles-arrows",
    onKeyDown: (event: React.KeyboardEvent) => event.preventDefault(),
  });

  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(AttachmentViewer, {
          files: FILES,
          at: 0,
          onAt: (at) => walked.push(at),
          onClose: () => {},
          note,
        }),
      ),
    ),
  );

  const press = (selector: string) =>
    act(() => {
      const target = document.querySelector(selector);

      if (target === null) throw new Error(`no ${selector} drawn`);
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
    });

  press("#handles-arrows");
  expect(walked).toEqual([]);

  press(".attachment-viewer");
  expect(walked).toEqual([1]);
  act(() => root.unmount());
});
