import "../src/app/app.css";
import { expect, onTestFinished, test } from "vitest";

const PHONE_WIDTH = 390;
const PHONE_INSET = 24;
const WIDE_GUTTER = 48;
const MARKER_ROOM = 24;
const TOUCH_TARGET = 44;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

function drawn(room: "narrow" | "wide", commented: boolean) {
  const page = document.documentElement;
  page.dataset.uiRoom = room;
  const column = document.body.appendChild(document.createElement("div"));
  column.className = "desktop-document @container/description-document";
  column.style.width = `${PHONE_WIDTH}px`;
  column.innerHTML = `
    <div class="description-document-body" ${commented ? "data-commented" : ""}>
      <div class="description-body">
        <div class="task-row">Accept page</div>
        <div class="description-unit"><p>Only an admin can add someone</p></div>
        <div class="comment-block-button"><div style="width: var(--ui-touch-target)">+</div></div>
      </div>
    </div>`;

  onTestFinished(() => {
    column.remove();
    delete page.dataset.uiRoom;
  });
  const from = column.getBoundingClientRect();

  return (selector: string) => {
    const box = column.querySelector(selector)?.getBoundingClientRect();

    if (box === undefined) throw new Error(`Nothing drawn for ${selector}`);

    return { left: box.left - from.left, right: from.right - box.right };
  };
}

test("a phone's task details stand on equal margins, and only commented words leave room for their markers", () => {
  const even = { left: PHONE_INSET, right: PHONE_INSET };
  const plain = drawn("narrow", false);
  expect(plain(".task-row")).toEqual(even);
  expect(plain(".description-unit > p")).toEqual(even);

  const commented = drawn("narrow", true);
  expect(commented(".task-row")).toEqual(even);
  expect(commented(".description-unit > p")).toEqual({
    left: PHONE_INSET,
    right: PHONE_INSET + MARKER_ROOM,
  });
});

test("a wide window keeps the comment gutter beside its document, commented or not", () => {
  const wide = { left: PHONE_INSET, right: WIDE_GUTTER };
  expect(drawn("wide", false)(".task-row")).toEqual(wide);
  expect(drawn("wide", true)(".description-unit > p")).toEqual(wide);
});

test("a phone's Comment button is centered in the margin, clear of the words beside it", () => {
  const button = drawn("narrow", false)(".comment-block-button");
  expect(PHONE_WIDTH - (button.left + button.right)).toBe(TOUCH_TARGET);
  expect(button.right + TOUCH_TARGET / 2).toBe(PHONE_INSET / 2);
});
