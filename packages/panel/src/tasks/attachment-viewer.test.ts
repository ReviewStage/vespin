// @vitest-environment jsdom

import { MOTION_DELAY_MS } from "@repo/brand";
import type { FileChip } from "@repo/features/attachment-model";
import { taskListFollowing } from "@repo/host/task-list-following";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { PanelHostData } from "../host-data.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { AttachmentViewer } from "./attachment-viewer.js";
import { MediaCommentsProvider } from "./media-comments-context.js";

const FILES = ["one.zip", "two.zip"].map((name) => ({
  name,
  mediaType: "application/zip",
  url: "data:application/zip;base64,UEs=",
}));

afterEach(() => {
  vi.useRealTimers();
});

test("an arrow key a control in the viewer handled, or one pressed in a menu, leaves the file where it is", () => {
  const walked: number[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const note = createElement(
    "span",
    null,
    createElement("span", {
      id: "handles-arrows",
      onKeyDown: (event: React.KeyboardEvent) => event.preventDefault(),
    }),
    createElement("span", { id: "menu", role: "menu" }),
  );

  act(() =>
    root.render(
      createElement(
        PanelHostData,
        { client: new QueryClient(), taskList: taskListFollowing().collections },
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
  press("#menu");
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
        PanelHostData,
        { client: new QueryClient(), taskList: taskListFollowing().collections },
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

const PICTURE = {
  name: "shot.png",
  mediaType: "image/png",
  url: "data:image/png;base64,iVBORw0KGgo=",
};

const ACTION = { label: "Add to description", icon: null, onPress: vi.fn() };

function named(element: Element): string {
  return element.getAttribute("aria-label") ?? element.textContent ?? "";
}

function drawViewer(
  file: FileChip,
  {
    room = SHELL_ROOM.WIDE,
    files = [file],
    onAt = () => {},
  }: { room?: ShellRoom; files?: readonly FileChip[]; onAt?: (at: number) => void } = {},
) {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  onTestFinished(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
  });
  act(() =>
    root.render(
      createElement(
        PanelHostData,
        { client: new QueryClient(), taskList: taskListFollowing().collections },
        createElement(
          ShellRoomContext,
          { value: room },
          createElement(
            MediaCommentsProvider,
            { value: { doors: { agents: undefined, me: undefined } } },
            createElement(AttachmentViewer, {
              files,
              at: 0,
              onAt,
              onClose: () => {},
              action: ACTION,
            }),
          ),
        ),
      ),
    ),
  );

  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
  const header = () => all(`${HEADER} :is(button, a)`).map(named);
  const items = () => all('[role^="menuitem"]').map(named);

  const press = (name: string) =>
    act(() => {
      const target = all(`${HEADER} button, [role^="menuitem"]`).find(
        (each) => named(each) === name,
      );

      if (target === undefined) throw new Error(`no ${name} drawn`);
      target.click();
    });

  const key = (pressed: string) =>
    act(() => {
      document
        .querySelector(".attachment-viewer")
        ?.dispatchEvent(new KeyboardEvent("keydown", { key: pressed, bubbles: true }));
    });

  return { header, items, press, key };
}

const HEADER = ".attachment-viewer :is(header, .ui-toolbar)";

const MORE = "Attachment actions";

test.each<{ kind: string; file: FileChip; held: string[] }>([
  {
    kind: "picture",
    file: PICTURE,
    held: [
      "Zoom out",
      "Fit image, 100%",
      "Zoom in",
      "Copy image",
      "Add to description",
      "Download file",
    ],
  },
  {
    kind: "recording with chapters",
    file: {
      name: "run.webm",
      mediaType: "video/webm",
      url: "data:video/webm;base64,GkXfow==",
      marks: [{ kind: "chapter", timeMs: 0, text: "Open" }],
    },
    held: ["Hide chapters", "Add to description", "Download file"],
  },
  {
    kind: "comparison",
    file: {
      name: "run.webm",
      mediaType: "video/webm",
      url: "data:video/webm;base64,GkXfow==",
      comparison: { beforeUrl: "data:video/webm;base64,GkXfow==" },
    },
    held: ["Add to description", "Download file"],
  },
  {
    kind: "sound clip",
    file: { name: "note.mp3", mediaType: "audio/mpeg", url: "data:audio/mpeg;base64,SUQz" },
    held: ["Add to description", "Download file"],
  },
])("the header of a $kind holds only its menu and Close", ({ file, held }) => {
  const viewer = drawViewer(file);

  expect(viewer.header()).toEqual([MORE, "Close"]);
  viewer.press(MORE);
  expect(viewer.items()).toEqual(held);
});

test("a zoomed picture shows its zoom in the header, and pressing it fits the picture", () => {
  const viewer = drawViewer(PICTURE);

  viewer.key("=");
  expect(viewer.header()).toEqual(["150%", MORE, "Close"]);
  viewer.press("150%");
  expect(viewer.header()).toEqual([MORE, "Close"]);

  viewer.press(MORE);
  viewer.press("Zoom in");
  viewer.press("Zoom in");
  expect(viewer.header()).toContain("225%");
  viewer.press("Fit image, 225%");
  expect(viewer.items()).toContain("Fit image, 100%");
  expect(viewer.header()).toEqual([MORE, "Close"]);
});

test.each([
  {
    room: SHELL_ROOM.WIDE,
    fitted: ["Comment", "Show comments", MORE, "Close"],
    zoomed: ["150%", "Comment", "Show comments", MORE, "Close"],
    first: ["Zoom out", "Fit image, 150%"],
  },
  {
    room: SHELL_ROOM.NARROW,
    fitted: ["Close", "Show comments", MORE],
    zoomed: ["Close", "150%", "Show comments", MORE],
    first: ["Comment", "Zoom out"],
  },
])(
  "a picture that takes comments keeps them in a $room header",
  ({ room, fitted, zoomed, first }) => {
    const viewer = drawViewer({ ...PICTURE, mediaId: "shot" }, { room });

    expect(viewer.header()).toEqual(fitted);
    viewer.key("=");
    expect(viewer.header()).toEqual(zoomed);
    viewer.press(MORE);
    expect(viewer.items().slice(0, 2)).toEqual(first);
  },
);

test("an arrow key in the open menu leaves the file where it is", () => {
  const walked = vi.fn();
  const viewer = drawViewer(PICTURE, { files: [PICTURE, PICTURE], onAt: walked });

  viewer.press(MORE);
  act(() => {
    document
      .querySelector('[role="menuitem"]')
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
  });
  expect(viewer.items()).not.toEqual([]);
  expect(walked).not.toHaveBeenCalled();
  viewer.key("ArrowRight");
  expect(walked).toHaveBeenCalledExactlyOnceWith(1);
});
