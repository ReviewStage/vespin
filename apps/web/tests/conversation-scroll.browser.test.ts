import "../src/app/app.css";
import {
  Conversation,
  ConversationContent,
  ConversationPlace,
  ConversationRows,
  ConversationScrollButton,
} from "@repo/ui/conversation";
import type { VirtualRowsHandle } from "@repo/ui/virtual-rows";
import { Fragment, createElement as h, type ReactNode, type RefObject } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, onTestFinished, test } from "vitest";
import { userEvent } from "vitest/browser";

const VIEW_PX = 400;
const ROW_PX = 90;
const AT_END_PX = 2;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
});

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

const painted = () =>
  new Promise<void>((done) => {
    requestAnimationFrame(() => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => done();
      port2.postMessage(undefined);
    });
  });

async function settle(frames = 20): Promise<void> {
  for (let count = 0; count < frames; count++) await frame();
}

interface Shown {
  readonly keys: readonly string[];
  readonly tail: number;
  readonly place?: ConversationPlace;
  readonly ownLast?: string;
}

const lines = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, index) => `line-${String(from + index)}`);

const KINDS = ["virtual", "plain"] as const;

function log(kind: (typeof KINDS)[number], opening: Shown) {
  const frameBox = document.body.appendChild(document.createElement("div"));
  frameBox.style.cssText = `width:600px;height:${String(VIEW_PX)}px;display:flex;flex-direction:column`;
  const root = createRoot(frameBox);
  const list: RefObject<HTMLDivElement | null> = { current: null };
  const handle: RefObject<VirtualRowsHandle | null> = { current: null };
  let shown = opening;

  const close = () => {
    root.unmount();
    frameBox.remove();
  };

  onTestFinished(close);

  const row = (key: string, last: boolean): ReactNode =>
    h("div", { key, "data-line": key, style: { height: last ? shown.tail : ROW_PX } }, key);

  const draw = () => {
    const { keys, place, ownLast } = shown;

    root.render(
      h(Conversation, {
        list,
        place,
        keys: kind === "plain" ? keys : undefined,
        children: h(
          Fragment,
          null,
          h(
            ConversationContent,
            { streams: true },
            kind === "plain"
              ? h("div", null, ...keys.map((key) => row(key, key === keys.at(-1))))
              : h(ConversationRows, {
                  keys,
                  estimate: 60,
                  gap: 0,
                  handle,
                  ownLast,
                  children: (index: number) => row(keys[index] ?? "", index === keys.length - 1),
                }),
          ),
          h(ConversationScrollButton),
        ),
      }),
    );
  };

  draw();

  const show = (next: Partial<Shown>) => {
    shown = { ...shown, ...next };
    draw();
  };

  const box = () => {
    if (list.current === null) throw new Error("No log drawn");

    return list.current;
  };

  return {
    box,
    handle,
    frameBox,
    close,
    show,
    gap: () => box().scrollHeight - box().clientHeight - box().scrollTop,
    top: (key: string) =>
      Math.round(
        (box().querySelector(`[data-line="${key}"]`)?.getBoundingClientRect().top ?? Number.NaN) -
          box().getBoundingClientRect().top,
      ),
    stream: async (frames: number) => {
      for (let count = 0; count < frames; count++) {
        show({ tail: shown.tail + 12 });
        await frame();
      }
    },
  };
}

type Log = ReturnType<typeof log>;

async function opened(kind: (typeof KINDS)[number], more: Partial<Shown> = {}): Promise<Log> {
  const drawn = log(kind, { keys: lines(100, 160), tail: ROW_PX, ...more });
  await settle();

  return drawn;
}

const wheel = (drawn: Log, y: number) => userEvent.wheel(drawn.box(), { delta: { y } });

const button = (drawn: Log) =>
  drawn.frameBox.querySelector<HTMLButtonElement>("button:not([inert])");

test.each(KINDS)("a %s log opens at its end and follows a streamed reply", async (kind) => {
  const drawn = await opened(kind);
  expect(drawn.gap()).toBeLessThanOrEqual(AT_END_PX);
  expect(button(drawn)).toBeNull();

  await drawn.stream(40);
  await settle();

  expect(drawn.gap()).toBeLessThanOrEqual(AT_END_PX);
  expect(button(drawn)).toBeNull();
});

function paintedGaps(drawn: Log): readonly number[] {
  const gaps: number[] = [];
  let laidOut = 0;
  let next = 0;

  const watching = new ResizeObserver(() => {
    laidOut = drawn.gap();
  });

  const keep = () => {
    gaps.push(laidOut);
    next = requestAnimationFrame(keep);
  };

  watching.observe(drawn.box());

  for (const inside of drawn.box().children) watching.observe(inside, { box: "border-box" });
  next = requestAnimationFrame(keep);

  onTestFinished(() => {
    watching.disconnect();
    cancelAnimationFrame(next);
  });

  return gaps;
}

test.each(KINDS)("a %s log never paints a streamed line below the fold", async (kind) => {
  const drawn = await opened(kind);
  const gaps = paintedGaps(drawn);
  await drawn.stream(30);
  await settle(5);

  expect(gaps.length).toBeGreaterThan(30);
  expect(Math.max(...gaps)).toBeLessThanOrEqual(AT_END_PX);
});

test.each(KINDS)("a %s log keeps its end in the frame its box shrinks", async (kind) => {
  const drawn = await opened(kind);
  const gaps = paintedGaps(drawn);
  drawn.frameBox.style.height = `${String(VIEW_PX - 60)}px`;
  await settle(5);

  expect(Math.max(...gaps)).toBeLessThanOrEqual(AT_END_PX);
});

test.each(KINDS)("a reader who scrolls up a %s log mid-stream stays there", async (kind) => {
  const drawn = await opened(kind);
  const streaming = drawn.stream(60);
  await settle(5);
  await wheel(drawn, -600);
  await settle(5);
  const at = drawn.box().scrollTop;
  await streaming;
  await settle();

  expect(drawn.gap()).toBeGreaterThan(400);
  expect(Math.abs(drawn.box().scrollTop - at)).toBeLessThanOrEqual(1);
  expect(button(drawn)).not.toBeNull();

  button(drawn)?.click();
  await settle(40);
  expect(drawn.gap()).toBeLessThanOrEqual(AT_END_PX);
  await drawn.stream(20);
  await settle();
  expect(drawn.gap()).toBeLessThanOrEqual(AT_END_PX);
});

test("a reader scrolling on up a log they have left is never scrolled by it", async () => {
  const drawn = await opened("plain");
  await wheel(drawn, -300);
  await settle();
  const box = drawn.box();
  const at = box.scrollTop;
  const native = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
  let writes = 0;

  Object.defineProperty(box, "scrollTop", {
    configurable: true,
    get: () => native?.get?.call(box),
    set: (top: number) => {
      writes++;
      native?.set?.call(box, top);
    },
  });

  for (let turn = 0; turn < 5; turn++) await wheel(drawn, -100);
  await settle();

  expect(box.scrollTop).toBeLessThan(at);
  expect(writes).toBe(0);
});

test("a match found mid-stream stays in view", async () => {
  const drawn = await opened("plain");
  const streaming = drawn.stream(40);
  await settle(5);
  const match = drawn.box().querySelector('[data-line="line-110"]');

  if (match === null) throw new Error("No line to find");
  await painted();
  document.getSelection()?.selectAllChildren(match);
  match.scrollIntoView();
  await streaming;
  await settle();

  expect(Math.abs(drawn.top("line-110"))).toBeLessThanOrEqual(1);
});

test.each(KINDS)("scrolling down at the end of a %s log keeps it following", async (kind) => {
  const drawn = await opened(kind);
  await wheel(drawn, 300);
  await settle(30);
  await drawn.stream(20);
  await settle();

  expect(drawn.gap()).toBeLessThanOrEqual(AT_END_PX);
});

test.each(KINDS)("dragging a %s log's scrollbar up mid-stream lets it go", async (kind) => {
  const drawn = await opened(kind);
  const streaming = drawn.stream(40);
  await settle(5);
  const box = drawn.box();
  box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));

  for (let step = 0, at = box.scrollTop; step < 10; step++) {
    await painted();
    at -= 60;
    box.scrollTop = at;
  }

  await painted();
  document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
  await streaming;
  await settle();

  expect(drawn.gap()).toBeGreaterThan(500);
});

test.each(KINDS)("a %s log shorter than its box follows once it outgrows it", async (kind) => {
  const drawn = await opened(kind, { keys: lines(0, 2) });
  await wheel(drawn, -200);
  await settle(5);
  await drawn.stream(50);
  await settle();

  expect(drawn.box().scrollHeight).toBeGreaterThan(VIEW_PX);
  expect(drawn.gap()).toBeLessThanOrEqual(AT_END_PX);
});

test.each(KINDS)("a %s log hidden as it opens stands at its end once shown", async (kind) => {
  const drawn = log(kind, { keys: lines(100, 160), tail: ROW_PX });
  drawn.frameBox.style.display = "none";
  await settle();
  drawn.frameBox.style.display = "flex";
  await settle();

  expect(drawn.gap()).toBeLessThanOrEqual(AT_END_PX);
});

test("older rows landing above leave the row in view where it stood", async () => {
  const drawn = await opened("virtual");
  await wheel(drawn, -2400);
  await settle();
  const seen = drawn.handle.current?.drawnKeys().find((key) => drawn.top(key) >= 0);

  if (seen === undefined) throw new Error("No row in view");
  const at = drawn.top(seen);
  drawn.show({ keys: lines(60, 160) });
  await settle();

  expect(Math.abs(drawn.top(seen) - at)).toBeLessThanOrEqual(1);
});

test("a row brought in mid-stream holds, and a sent message returns to the end", async () => {
  const drawn = await opened("virtual", { ownLast: "a" });
  const streaming = drawn.stream(60);
  await settle(10);
  expect(drawn.handle.current?.bringIn("line-105")).toBe(true);
  await streaming;
  await settle();

  expect(drawn.top("line-105")).toBeGreaterThanOrEqual(0);
  expect(drawn.top("line-105")).toBeLessThan(VIEW_PX);

  drawn.show({ ownLast: "b", keys: lines(100, 161), tail: ROW_PX });
  await settle(40);
  expect(drawn.gap()).toBeLessThanOrEqual(AT_END_PX);
});

test("a log reopens where its reader left it", async () => {
  const place = new ConversationPlace();
  const first = await opened("virtual", { place });
  await wheel(first, -1500);
  await settle();
  const key = place.at?.key;

  if (key === undefined) throw new Error("No place kept");
  const at = first.top(key);
  first.close();

  const again = await opened("virtual", { place });
  expect(Math.abs(again.top(key) - at)).toBeLessThanOrEqual(1);
  await again.stream(20);
  await settle();
  expect(Math.abs(again.top(key) - at)).toBeLessThanOrEqual(1);
});
