// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { relayout } from "../../testing/resize-observer.js";
import {
  Conversation,
  ConversationContent,
  ConversationLanding,
  ConversationPlace,
  ConversationRows,
  ConversationScrollButton,
} from "./conversation.js";

/**
 * conversation.test.ts -- a log opens on its newest line, offers the way
 * back to it once the reader scrolls away, keeps to its newest line as
 * something floating over its end takes more room or its box shrinks, as a
 * phone's keyboard shrinks it, and asks for older lines
 * as the reader nears its top, counts the lines landing below a reader
 * scrolled up it, opens drawn again where its kept place says the reader
 * left it, and stands the room at its end its class says. jsdom lays nothing out, so the log's heights
 * are stood in for.
 */

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

/** The room, in pixels, the logs laid out stand past their lines, as what floats over their end asks. */
let floated = 0;

/** The height, in pixels, of the box the logs laid out scroll in. */
let boxHeight = 600;

/** Whether the logs laid out are hidden, as a pane drawn over one hides it, which reads no height and no scroll. */
let hidden = false;

/** Lays out every log drawn from now on as 2000px of lines in a box `height` tall, its rows' block 16px down it, and the room past them `floated` says. */
function logsLaidOut(height: number): void {
  floated = 0;
  boxHeight = height;
  hidden = false;
  const tops = new WeakMap<Element, number>();
  const isLog = (element: Element) => element.getAttribute("role") === "log";
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return isLog(this) ? 2000 + floated : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return isLog(this) && !hidden ? boxHeight : 0;
  });
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("ui-virtual-rows") ? 16 : 0;
  });
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) {
    return hidden ? 0 : (tops.get(this) ?? 0);
  });
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (
    this: Element,
    to: number,
  ) {
    tops.set(this, Math.max(0, Math.min(to, isLog(this) ? 2000 - boxHeight + floated : 0)));
  });
}

/** The way back to the newest line, where it shows. */
const WAY_BACK = "[aria-label='Scroll to the newest line']";

/** Scrolls `box` to `top` as the browser would, so the log hears it. */
function scroll(box: HTMLElement, top: number): void {
  box.scrollTop = top;
  act(() => {
    box.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
}

/** Draws a long log of ten lines, asking for older lines through `onNearTop` where one is handed and keeping where it is left in `place` where one is handed, and answers its box, ways to draw it again with room floating over its end or with other lines, and its leaving. */
function mountLog(onNearTop?: () => void, place?: ConversationPlace, height = 600) {
  logsLaidOut(height);
  // jsdom has no `scrollTo` on an element, which the virtualizer writes through.
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value(this: HTMLElement, options?: ScrollToOptions) {
      if (options?.top !== undefined) this.scrollTop = options.top;
    },
  });
  let keys = Array.from({ length: 10 }, (_, index) => `line-${index}`);
  let counted: readonly string[] | undefined;
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const draw = (overEnd: number) =>
    root.render(
      createElement(
        Conversation,
        { onNearTop, overEnd, place },
        createElement(
          ConversationContent,
          null,
          createElement(ConversationRows, {
            keys,
            lines: counted,
            estimate: 160,
            gap: 12,
            children: (index: number) => createElement("p", null, keys[index]),
          }),
        ),
        createElement(ConversationScrollButton),
      ),
    );

  act(() => draw(0));
  const box = container.querySelector<HTMLElement>("[role=log]") ?? assert.fail("the log");

  const float = (room: number) => {
    floated = room;
    act(() => draw(room));
  };

  const land = (rows: readonly string[], lines?: readonly string[]) => {
    keys = [...rows];
    counted = lines;
    act(() => draw(floated));
  };

  const leave = () => act(() => root.unmount());

  return { container, box, float, land, leave };
}

test("a long log opens on its newest line, and offers the way back to it once the reader scrolls away", () => {
  const { container, box } = mountLog();
  scroll(box, box.scrollTop);
  assert.equal(box.scrollTop, 1400, "the log stands at its end");
  assert.equal(container.querySelector(WAY_BACK), null, "at its end it offers no way back");
  // The reader turns the wheel up, which is what lets go of the end.
  act(() => {
    box.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  });
  scroll(box, 300);
  const back = container.querySelector<HTMLButtonElement>(WAY_BACK) ?? assert.fail("the way back");
  act(() => back.click());
  scroll(box, box.scrollTop);
  assert.equal(box.scrollTop, 1400, "the way back takes the log to its end");
  assert.equal(container.querySelector(WAY_BACK), null);
});

test("a log drawn again with its place kept opens on the line the reader left it scrolled to, and at its end where they left it there", () => {
  const place = new ConversationPlace();
  const first = mountLog(undefined, place);
  act(() => {
    first.box.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  });
  scroll(first.box, 300);
  first.leave();

  const again = mountLog(undefined, place);
  assert.equal(again.box.scrollTop, 300, "it opens where it was left");
  assert.notEqual(again.container.querySelector(WAY_BACK), null, "it offers the way back");
  scroll(again.box, 1400);
  again.leave();

  const atEnd = mountLog(undefined, place);
  scroll(atEnd.box, atEnd.box.scrollTop);
  assert.equal(atEnd.box.scrollTop, 1400, "left at its end, it opens at its end");
  assert.equal(atEnd.container.querySelector(WAY_BACK), null);
});

test("a log let go while hidden, as a thread drawn over a chat hides it, keeps the line it was last shown scrolled to", () => {
  const place = new ConversationPlace();
  const first = mountLog(undefined, place);
  act(() => {
    first.box.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  });
  scroll(first.box, 300);
  hidden = true;
  first.leave();

  const again = mountLog(undefined, place);
  assert.equal(again.box.scrollTop, 300, "it opens where it was last shown");
});

test("a log opened on its kept place keeps to its end where its lines all fit its box", () => {
  const place = new ConversationPlace();
  const first = mountLog(undefined, place);
  act(() => {
    first.box.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  });
  scroll(first.box, 300);
  first.leave();

  // The window has grown tall enough for every line, so the box's scroll can only stand at its top.
  const again = mountLog(undefined, place, 2000);
  act(() => relayout());
  assert.ok(
    again.container.querySelector(WAY_BACK) === null,
    "it keeps to its end, offering no way back",
  );
});

test("a log whose first scroll from its end brings a line just focused into view keeps that place", () => {
  const place = new ConversationPlace();
  const first = mountLog(undefined, place);

  const line =
    [...first.box.querySelectorAll<HTMLElement>("p")].at(0) ?? assert.fail("a line is drawn");

  line.tabIndex = 0;
  act(() => line.focus());

  // The focused line stands within the box's view as the scroll that brought it in is heard.
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    return this.getAttribute("role") === "log"
      ? new DOMRect(0, 0, 800, 600)
      : new DOMRect(0, 100, 800, 40);
  });

  scroll(first.box, 1000);
  rect.mockRestore();
  first.leave();

  const again = mountLog(undefined, place);
  assert.equal(again.box.scrollTop, 1000, "it opens where the focus brought it");
});

test("a log that kept to its end once its lines all fit opens at its end the next time, though its box is short again", () => {
  const place = new ConversationPlace();
  const first = mountLog(undefined, place);
  act(() => {
    first.box.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  });
  scroll(first.box, 300);
  first.leave();

  const tall = mountLog(undefined, place, 2000);
  act(() => relayout());
  tall.leave();

  const again = mountLog(undefined, place);
  scroll(again.box, again.box.scrollTop);
  assert.equal(again.box.scrollTop, 1400, "it opens at its end");
});

test("a log opened on a line it lands on, as a thread at its New rule, stays there though its lines all fit its box", () => {
  logsLaidOut(2000);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(
        Conversation,
        null,
        createElement(
          ConversationContent,
          null,
          createElement(ConversationLanding, null, createElement("p", null, "New")),
        ),
        createElement(ConversationScrollButton),
      ),
    ),
  );
  act(() => relayout());
  assert.ok(container.querySelector(WAY_BACK) !== null, "it stays let go of its end");
});

test("lines landing below a reader scrolled up the log are counted on the way back, older lines read in above are not", () => {
  const { container, box, land } = mountLog();
  const lines = Array.from({ length: 10 }, (_, index) => `line-${index}`);
  act(() => {
    box.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  });
  scroll(box, 300);
  // Two older lines read in above, and two new ones landing below.
  land(["older-1", "older-0", ...lines, "line-10", "line-11"]);

  const back =
    container.querySelector<HTMLButtonElement>("[aria-label='Scroll down to 2 new']") ??
    assert.fail("the way back, counting the two below");

  assert.equal(back.textContent, "2 new");
  act(() => back.click());
  scroll(box, box.scrollTop);
  assert.equal(box.scrollTop, 1400, "the way back takes the log to its end");
  // Scrolled away again, nothing has landed since.
  act(() => {
    box.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  });
  scroll(box, 300);
  assert.notEqual(container.querySelector(WAY_BACK), null, "the count let go at the end");
});

test("a line landing above rows that are no lines, as a reply not delivered and the reply box are, is counted", () => {
  const { container, box, land } = mountLog();
  const lines = Array.from({ length: 10 }, (_, index) => `line-${index}`);
  land([...lines, "not-delivered", "reply-box"], lines);
  act(() => {
    box.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  });
  scroll(box, 300);
  land([...lines, "line-10", "not-delivered", "reply-box"], [...lines, "line-10"]);
  assert.notEqual(container.querySelector("[aria-label='Scroll down to 1 new']"), null);
});

test("a log standing at its end keeps to it as something floating over its end takes more room", () => {
  const { container, box, float } = mountLog();
  scroll(box, box.scrollTop);
  assert.equal(box.scrollTop, 1400);
  float(300);
  scroll(box, box.scrollTop);
  assert.equal(box.scrollTop, 1700, "the log follows its end past the room");
  assert.equal(container.querySelector(WAY_BACK), null, "at its end it offers no way back");
});

test("a log standing at its end keeps to it as its box shrinks, as a phone's keyboard shrinks it", () => {
  const { box } = mountLog();
  scroll(box, box.scrollTop);
  assert.equal(box.scrollTop, 1400);
  boxHeight = 300;
  act(() => relayout());
  scroll(box, box.scrollTop);
  assert.equal(box.scrollTop, 1700, "the log keeps its newest line in view");
});

test("a log asks for its older lines as the reader scrolls up near its top", () => {
  const asked: string[] = [];
  const { box } = mountLog(() => void asked.push("older"));
  scroll(box, 1400);
  asked.splice(0);
  scroll(box, 1000);
  assert.deepEqual(asked, [], "a scroll up far from the top asks for nothing");
  scroll(box, 400);
  assert.deepEqual(asked, ["older"], "a scroll up within a screen of the top asks for older lines");
});

test("a log's room at its end is the one its block's class says, and follows the class as it changes", () => {
  const theme = document.head.appendChild(document.createElement("style"));
  theme.textContent = ".roomy { --conversation-log-end: 40px; }";
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const draw = (className?: string) =>
    root.render(
      createElement(
        Conversation,
        null,
        createElement(
          ConversationContent,
          { className },
          createElement(ConversationRows, {
            keys: ["line-0"],
            estimate: 100,
            gap: 0,
            children: () => createElement("p", null, "line-0"),
          }),
        ),
      ),
    );

  // One line of 100px, and the room past it the class says.
  const rowsHeight = () =>
    container.querySelector<HTMLElement>(".ui-virtual-rows")?.style.height ??
    assert.fail("the rows");

  act(() => draw());
  assert.equal(rowsHeight(), "100px", "a block whose class says no room stands none");
  act(() => draw("roomy"));
  assert.equal(rowsHeight(), "140px", "a class that says room stands it past the lines");
  act(() => draw());
  assert.equal(rowsHeight(), "100px", "and lets it go as the class does");
  theme.remove();
});
