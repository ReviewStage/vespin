// @vitest-environment jsdom

import { MOTION_DELAY_MS } from "@repo/brand";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { AttachmentViewer } from "./attachment-viewer.js";

const FILES = ["one.zip", "two.zip"].map((name) => ({
  name,
  mediaType: "application/zip",
  url: "data:application/zip;base64,UEs=",
}));

afterEach(() => {
  vi.useRealTimers();
});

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

test.each([
  { focus: "in the viewer", from: () => document.querySelector(".attachment-viewer") },
  { focus: "outside it", from: () => document.body },
])("one Escape closes the viewer under a button's tooltip, with focus $focus", ({ from }) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const onClose = vi.fn();
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(AttachmentViewer, { files: FILES, at: 0, onAt: () => {}, onClose }),
      ),
    ),
  );
  act(() => {
    document
      .querySelector('.attachment-viewer button[aria-label="Close"]')
      ?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
  });
  act(() => {
    vi.advanceTimersByTime(MOTION_DELAY_MS.HINT);
  });
  expect(document.querySelector("[role=tooltip]")).not.toBeNull();

  act(() => {
    from()?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  act(() => {
    vi.runAllTimers();
  });
  expect(onClose).toHaveBeenCalledOnce();
  act(() => root.unmount());
});
