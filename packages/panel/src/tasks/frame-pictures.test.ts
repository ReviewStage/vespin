// @vitest-environment jsdom

import {
  PAGE_PICTURE_SCRIPT,
  pagePicturePressSchema,
  pagePicturesOf,
} from "@repo/features/page-picture";
import { Option, Schema } from "effect";
import { afterEach, expect, test, vi } from "vitest";

const RED_DOT = "data:image/png;base64,iVBORw0KGgo=";

const BLUE_DOT = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";

const readPress = Schema.decodeUnknownOption(pagePicturePressSchema);

let frame: HTMLIFrameElement | undefined;

afterEach(() => {
  frame?.remove();
  frame = undefined;
});

function clickIn(bodyHtml: string, selector: string) {
  frame = document.createElement("iframe");
  document.body.append(frame);
  const doc = frame.contentDocument;
  // SAFETY: jsdom's iframe window carries the DOM constructors the page script reads.
  const win = frame.contentWindow as (Window & typeof globalThis) | null;

  if (doc === null || win === null) throw new Error("missing iframe document");
  doc.open();
  doc.write(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  doc.close();
  const postMessage = vi.fn();

  new Function(
    "document",
    "parent",
    "addEventListener",
    "removeEventListener",
    "Element",
    "setTimeout",
    PAGE_PICTURE_SCRIPT,
  )(
    doc,
    { postMessage },
    win.addEventListener.bind(win),
    win.removeEventListener.bind(win),
    win.Element,
    win.setTimeout.bind(win),
  );

  const target = doc.querySelector(selector);

  if (target === null) throw new Error(`missing ${selector}`);
  target.dispatchEvent(new win.MouseEvent("click", { bubbles: true, cancelable: true }));

  return postMessage.mock.calls.map(([message]) =>
    Option.map(readPress(message), (press) => pagePicturesOf(press)),
  );
}

test("a picture pressed on a page opens in the viewer among the page's pictures", () => {
  const opened = clickIn(
    `<img src="${RED_DOT}" alt="Red dot"><a href="https://example.com"><img src="${BLUE_DOT}"></a><img id="blue" src="${BLUE_DOT}">`,
    "#blue",
  );

  expect(opened).toEqual([
    Option.some({
      files: [
        { name: "Red dot", mediaType: "image/png", url: RED_DOT, alt: "Red dot" },
        { name: "Picture", mediaType: "image/gif", url: BLUE_DOT, alt: "" },
      ],
      at: 1,
    }),
  ]);
});

test("a picture a link wraps goes where the link goes, not to the viewer", () => {
  const opened = clickIn(
    `<a href="https://example.com"><img id="linked" src="${RED_DOT}"></a>`,
    "#linked",
  );

  expect(opened).toEqual([]);
});
