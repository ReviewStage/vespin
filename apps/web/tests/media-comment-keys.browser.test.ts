import "../src/app/app.css";
import {
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { COMMENT_SUBJECT, IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { AttachmentViewer } from "@repo/panel/tasks/attachment-viewer";
import { MediaCommentsProvider } from "@repo/panel/tasks/media-comments-context";
import { fakeActPort } from "@repo/panel/testing/app-bridge";
import { handState } from "@repo/panel/testing/app-state";
import { settle, withQueryClient } from "@repo/panel/testing/copy-feedback";
import { act, createElement as h, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "11111111-1111-4111-8111-111111111112";
const REGION = { x: 0.2, y: 0.2, width: 0.3, height: 0.3 };

const FILES = [FIRST, SECOND].map((mediaId, at) => ({
  name: `picture-${String(at)}.svg`,
  mediaType: "image/svg+xml",
  mediaId,
  url: `data:image/svg+xml;base64,${btoa(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="${at === 0 ? "slategray" : "teal"}"/></svg>`,
  )}`,
}));

const THREAD: DescriptionCommentThread = {
  id: "22222222-2222-4222-8222-222222222222",
  scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
  quote: "picture-0.svg",
  media: { id: FIRST, region: REGION },
  section: "",
  status: DESCRIPTION_COMMENT_STATUS.OPEN,
  entries: [
    {
      id: "entry-1",
      kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
      writer: { actor: "member", by: { userId: "user-1", name: "Ada" } },
      at: 1,
      words: "Tighten this gap",
    },
  ],
  createdAt: 1,
  updatedAt: 1,
  revision: 1,
};

const drawn = (selector: string) => document.querySelector<HTMLElement>(selector);

function need(selector: string): HTMLElement {
  const found = drawn(selector);

  if (found === null) throw new Error(`no ${selector} drawn`);

  return found;
}

const CARD = ".ui-rect-float:not([inert])";
const PICTURE = ".ui-zoom-image";
const CAPTURE = ".ui-media-comment-capture";
const FIELD = ".comment-composer [contenteditable=true]";

const shownPicture = () => drawn(PICTURE)?.getAttribute("alt");
const zoomOf = () => drawn(PICTURE)?.dataset.zoom;
const press = (keys: string) => userEvent.keyboard(keys);
const startCommenting = () => userEvent.click(need('button[aria-label="Comment"]'));

async function openCard(): Promise<void> {
  await userEvent.click(need(".page-comment-pin button"));
  await expect.poll(() => drawn(`${CARD} ${FIELD}`), { timeout: 10_000 }).not.toBeNull();
}

async function pickPoint(): Promise<void> {
  await startCommenting();
  await userEvent.click(need(CAPTURE), { position: { x: 200, y: 150 } });
  await expect.poll(() => document.activeElement?.matches(FIELD)).toBe(true);
}

const pressPicture = () => userEvent.click(need(PICTURE), { position: { x: 280, y: 20 } });

const pressBeside = () =>
  userEvent.click(need(".attachment-viewer-body"), { position: { x: 5, y: 300 } });

async function openViewer({ reviews = false } = {}) {
  localStorage.clear();
  await page.viewport(1200, 800);
  const onClose = vi.fn();
  const posted: string[] = [];

  const refused = (words: string) => {
    posted.push(words);

    return Promise.reject(new Error("The test keeps no comment."));
  };

  fakeActPort({
    [ACT_KIND.TASKS_COMMENT_START]: ({ start }) => refused(start.words),
    [ACT_KIND.TASKS_COMMENT_ACT]: ({ action }) =>
      refused("words" in action ? action.words : action.action),
  });
  handState(
    {},
    {
      tasks: IDLE_TASKS_VIEW,
      [LIVE_READ.DESCRIPTION_COMMENTS]: {
        [COMMENT_SUBJECT.DESCRIPTION]: {},
        [COMMENT_SUBJECT.PAGE]: {},
        [COMMENT_SUBJECT.MEDIA]: { [FIRST]: { rows: [THREAD] }, [SECOND]: { rows: [] } },
      },
    },
  );

  function Viewer() {
    const [at, setAt] = useState(0);

    return h(AttachmentViewer, { files: FILES, at, onAt: setAt, onClose, reviews });
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));

  onTestFinished(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });
  await act(async () =>
    root.render(
      withQueryClient(
        h(MediaCommentsProvider, {
          value: { doors: { agents: undefined, me: "user-1" } },
          children: h(Viewer),
        }),
      ),
    ),
  );
  await settle();
  await expect.poll(() => drawn(".page-comment-pin button"), { timeout: 10_000 }).not.toBeNull();

  return { onClose, posted };
}

test.each([
  { state: "comment mode", enter: startCommenting, layer: CAPTURE },
  { state: "an open comment", enter: openCard, layer: CARD },
  { state: "a new comment", enter: pickPoint, layer: CARD },
])("Escape leaves $state first and closes the viewer second", async ({ enter, layer }) => {
  const { onClose } = await openViewer();
  await enter();
  expect(drawn(layer)).not.toBeNull();

  await press("{Escape}");
  await expect.poll(() => drawn(layer)).toBeNull();
  expect(onClose).not.toHaveBeenCalled();

  await press("{Escape}");
  await expect.poll(() => onClose.mock.calls.length).toBe(1);
});

test.each([
  { state: "comment mode", enter: startCommenting },
  { state: "an open comment", enter: openCard },
  { state: "a new comment with nothing typed", enter: pickPoint },
])("an arrow key in $state shows the next picture without the last one's comment", async (each) => {
  await openViewer();
  await each.enter();

  await press("{ArrowRight}");
  await expect.poll(shownPicture).toBe("picture-1.svg");
  expect(drawn(".ui-rect-float")).toBeNull();
  expect(drawn(CAPTURE)).toBeNull();

  await press("{ArrowLeft}");
  await expect.poll(shownPicture).toBe("picture-0.svg");
});

test("an arrow key moves the caret in a typed comment, and works the viewer once it is sent", async () => {
  await openViewer();
  await pickPoint();
  await press("ac{ArrowLeft}b");
  expect(need(FIELD).textContent).toBe("abc");
  expect(shownPicture()).toBe("picture-0.svg");

  await press("{Enter}");
  await expect.poll(() => drawn(FIELD)).toBeNull();
  await press("{ArrowRight}");
  await expect.poll(shownPicture).toBe("picture-1.svg");
});

test("a caret moved just after a comment field takes focus stays where it went", async () => {
  await openViewer();
  await pickPoint();
  await press("ac");

  const field = need(FIELD);
  const heldBack = new AbortController();
  onTestFinished(() => heldBack.abort());
  field.blur();
  window.addEventListener("selectionchange", (event) => event.stopImmediatePropagation(), {
    capture: true,
    signal: heldBack.signal,
  });

  field.focus();
  const editorFocusSettled = new Promise((resolve) => setTimeout(resolve, 20));
  document.getSelection()?.modify("move", "backward", "character");
  await editorFocusSettled;
  heldBack.abort();

  await press("b");
  expect(field.textContent).toBe("abc");
});

test.each([
  { by: "Cancel", leave: () => userEvent.click(page.getByRole("button", { name: "Cancel" })) },
  { by: "the Comment button", leave: startCommenting },
  { by: "a press beside the picture", leave: pressBeside },
])("$by leaves comment mode with the viewer's keys working", async ({ leave }) => {
  const { onClose } = await openViewer();
  await startCommenting();

  await leave();
  await expect.poll(() => drawn(CAPTURE)).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  await press("{ArrowRight}");
  await expect.poll(shownPicture).toBe("picture-1.svg");
});

test("the zoom keys zoom in comment mode", async () => {
  await openViewer();
  await startCommenting();

  await press("=");
  await expect.poll(zoomOf).toBe("zoomed");
  await press("0");
  await expect.poll(zoomOf).toBe("fitted");
  expect(drawn(CAPTURE)).not.toBeNull();
});

test("an open comment stays under its region as the picture zooms", async () => {
  await openViewer();
  await openCard();

  const besideRegion = () => {
    const card = need(CARD).getBoundingClientRect();
    const region = need(".ui-media-comment-box").getBoundingClientRect();

    return Math.round(card.left - region.left);
  };

  const before = besideRegion();
  const start = need(".ui-media-comment-box").getBoundingClientRect().width;

  await press("=");
  await expect
    .poll(() => need(".ui-media-comment-box").getBoundingClientRect().width)
    .toBeGreaterThan(start);
  await expect.poll(besideRegion).toBe(before);
});

test.each([
  { where: "on the picture", away: pressPicture },
  { where: "beside the picture", away: pressBeside },
])("a press $where closes an open comment and nothing else", async ({ away }) => {
  const { onClose } = await openViewer();
  await openCard();

  await away();
  await expect.poll(() => drawn(CARD)).toBeNull();
  expect(zoomOf()).toBe("fitted");
  expect(onClose).not.toHaveBeenCalled();
});

test("an open comment stays while a held reply on it is edited, and closes once the edit ends", async () => {
  const { onClose } = await openViewer({ reviews: true });
  await openCard();
  await userEvent.fill(need(`${CARD} ${FIELD}`), "Use 8px");
  await userEvent.click(page.getByRole("button", { name: "Add to review" }));
  await userEvent.click(page.getByRole("button", { name: "Comment actions" }).last());
  await userEvent.click(page.getByRole("menuitem", { name: /^Edit/ }));

  const edited = () =>
    drawn(`${CARD} .comment-composer[data-mode=edit] [contenteditable=true]`)?.textContent;

  await expect.poll(edited).toBe("Use 8px");

  await pressPicture();
  await pressBeside();
  await userEvent.click(need(".page-comment-pin button"));
  need(FIELD).blur();
  await press("{Escape}");
  expect(edited()).toBe("Use 8px");
  expect(onClose).not.toHaveBeenCalled();

  await userEvent.click(need(`${CARD} .comment-composer[data-mode=edit] [contenteditable=true]`));
  await press("{Escape}");
  await expect.poll(edited).toBeUndefined();
  await pressPicture();
  await expect.poll(() => drawn(CARD)).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
});

const inReview = () => page.getByRole("button", { name: /^Review, 1 pending/ }).elements().length;

const postFromMenu = async () => {
  await userEvent.click(page.getByRole("button", { name: "More ways to send" }));
  await userEvent.click(page.getByRole("menuitem", { name: /^Post immediately/ }));
};

const BOXES = [
  { box: "a new comment", enter: pickPoint },
  { box: "a reply in a thread", enter: openCard },
];

const ADD_WAYS = [
  { by: "Enter", add: () => press("{Enter}") },
  {
    by: "Add to review",
    add: () => userEvent.click(page.getByRole("button", { name: "Add to review" })),
  },
];

const POST_WAYS = [
  { by: "Control+Enter", post: () => press("{Control>}{Enter}{/Control}") },
  { by: "Command+Enter", post: () => press("{Meta>}{Enter}{/Meta}") },
  { by: "Post immediately in the menu", post: postFromMenu },
];

test.each(BOXES.flatMap((box) => ADD_WAYS.map((way) => ({ ...box, ...way }))))(
  "$by adds $box to the review and posts nothing",
  async ({ enter, add }) => {
    const { posted } = await openViewer({ reviews: true });
    await enter();
    await userEvent.fill(need(`${CARD} ${FIELD}`), "Use 8px");
    await add();

    await expect.poll(inReview).toBe(1);
    expect(posted).toEqual([]);
  },
);

test.each(BOXES.flatMap((box) => POST_WAYS.map((way) => ({ ...box, ...way }))))(
  "$by posts $box at once and leaves the review empty",
  async ({ enter, post }) => {
    const { posted } = await openViewer({ reviews: true });
    await enter();
    await userEvent.fill(need(`${CARD} ${FIELD}`), "Use 8px");
    await post();

    await expect.poll(() => posted).toEqual(["Use 8px"]);
    expect(inReview()).toBe(0);
  },
);

async function openHeldCard(): Promise<{ onClose: () => void; posted: string[] }> {
  const opened = await openViewer({ reviews: true });
  await pickPoint();
  await press("Use 8px{Enter}");

  const pin = page.getByRole("button", { name: "1 comment in your review" });
  await expect.element(pin).toBeVisible();
  const at = pin.element().getBoundingClientRect();
  const picture = need(PICTURE).getBoundingClientRect();
  expect(at.left).toBeGreaterThan(picture.left);
  expect(at.right).toBeLessThan(picture.right);

  await userEvent.click(pin);
  await expect.poll(() => drawn(CARD)?.textContent).toContain("Use 8px");

  return opened;
}

const heldPins = () =>
  page.getByRole("button", { name: "1 comment in your review" }).elements().length;

test("a comment in the review has a pin on the picture, whose card Escape closes first", async () => {
  const { onClose, posted } = await openHeldCard();

  await press("{Escape}");
  await expect.poll(() => drawn(CARD)).toBeNull();
  expect(heldPins()).toBe(1);
  expect(onClose).not.toHaveBeenCalled();
  expect(posted).toEqual([]);

  await press("{ArrowRight}");
  await expect.poll(shownPicture).toBe("picture-1.svg");
  expect(heldPins()).toBe(0);
});

test("deleting a comment from its pin's card takes the pin and leaves Escape to the viewer", async () => {
  const { onClose } = await openHeldCard();
  await userEvent.click(page.getByRole("button", { name: "Comment actions" }));
  await userEvent.click(page.getByRole("menuitem", { name: /^Delete/ }));

  await expect.poll(() => drawn(CARD)).toBeNull();
  await expect.poll(heldPins).toBe(0);
  await press("{Escape}");
  await expect.poll(() => vi.mocked(onClose).mock.calls.length).toBe(1);
});
