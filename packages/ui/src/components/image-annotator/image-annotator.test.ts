// @vitest-environment jsdom

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { type AnnotatedImageResult, ImageAnnotator } from "./image-annotator.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function render(element: ReactElement): HTMLElement {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));

  return container;
}

function pointerEvent(type: string, clientX: number, clientY: number): Event {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button: 0,
  });

  Object.defineProperty(event, "pointerId", { value: 1 });

  return event;
}

function dragOn(stage: HTMLElement, from: [number, number], to: [number, number]): void {
  act(() => {
    stage.dispatchEvent(pointerEvent("pointerdown", from[0], from[1]));
    stage.dispatchEvent(pointerEvent("pointermove", to[0], to[1]));
    stage.dispatchEvent(pointerEvent("pointerup", to[0], to[1]));
  });
}

function mockStageRect(stage: HTMLElement): void {
  vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    right: 400,
    bottom: 200,
    width: 400,
    height: 200,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

function mockCanvasComposite(): void {
  const noop = () => undefined;

  const fakeContext = {
    drawImage: noop,
    save: noop,
    restore: noop,
    beginPath: noop,
    moveTo: noop,
    arcTo: noop,
    closePath: noop,
    stroke: noop,
    arc: noop,
    fill: noop,
    fillText: noop,
    lineWidth: 0,
    strokeStyle: "",
    fillStyle: "",
    font: "",
    textAlign: "center",
    textBaseline: "middle",
  };

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      // SAFETY: jsdom has no 2D canvas implementation; stub only the drawing calls used by compositeAnnotatedImage.
      fakeContext as never,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
    callback(new Blob(["png-bytes"], { type: "image/png" }));
  });
}

function typeNote(field: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("ImageAnnotator", () => {
  test("dragging draws boxes, undo removes the last, and clear removes all", () => {
    const container = render(
      createElement(ImageAnnotator, {
        src: "data:image/png;base64,iVBORw0KGgo=",
        alt: "Screenshot",
        onSend: () => undefined,
      }),
    );

    const stage = container.querySelector<HTMLElement>(
      'section[aria-label="Screenshot markup area"]',
    );

    expect(stage).not.toBeNull();

    if (stage === null) return;
    mockStageRect(stage);

    const sendButton = container.querySelector<HTMLButtonElement>(
      'button[type="button"]:last-of-type',
    );

    expect(sendButton?.disabled).toBe(true);

    dragOn(stage, [40, 20], [160, 100]);
    expect(container.textContent).toContain("1 box");
    expect(container.querySelectorAll('section[aria-label^="Box "]').length).toBe(1);

    dragOn(stage, [200, 40], [320, 140]);
    expect(container.textContent).toContain("2 boxes");
    expect(container.querySelectorAll('section[aria-label^="Box "]').length).toBe(2);

    const undoButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Undo last box"]',
    );

    expect(undoButton).not.toBeNull();
    act(() => undoButton?.click());
    expect(container.textContent).toContain("1 box");

    const clearButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear all boxes"]',
    );

    expect(clearButton).not.toBeNull();
    act(() => clearButton?.click());
    expect(container.querySelectorAll('section[aria-label^="Box "]').length).toBe(0);
    expect(container.textContent).toContain("Drag on the image to highlight an area");
  });

  test("composites drawn boxes and sends the PNG blob with the note", async () => {
    mockCanvasComposite();
    let received: AnnotatedImageResult | undefined;

    const container = render(
      createElement(ImageAnnotator, {
        src: "data:image/png;base64,iVBORw0KGgo=",
        alt: "Screenshot",
        onSend: (result) => {
          received = result;
        },
      }),
    );

    const img = container.querySelector<HTMLImageElement>("img");
    expect(img).not.toBeNull();

    if (img !== null) {
      Object.defineProperty(img, "naturalWidth", { value: 800, configurable: true });
      Object.defineProperty(img, "naturalHeight", { value: 400, configurable: true });
    }

    const stage = container.querySelector<HTMLElement>(
      'section[aria-label="Screenshot markup area"]',
    );

    expect(stage).not.toBeNull();

    if (stage === null) return;
    mockStageRect(stage);
    dragOn(stage, [40, 20], [200, 120]);

    const field = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Note for annotated screenshot"]',
    );

    expect(field).not.toBeNull();

    if (field !== null) typeNote(field, "Align this header");

    const sendButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent?.trim() === "Send",
    );

    expect(sendButton).not.toBeNull();
    expect(sendButton?.disabled).toBe(false);

    await act(async () => {
      sendButton?.click();
      await Promise.resolve();
    });

    expect(received).toBeDefined();
    expect(received?.note).toBe("Align this header");
    expect(received?.boxes.length).toBe(1);
    expect(received?.blob.type).toBe("image/png");
  });

  test("pressing Escape invokes onCancel", () => {
    const onCancel = vi.fn();

    const container = render(
      createElement(ImageAnnotator, {
        src: "data:image/png;base64,iVBORw0KGgo=",
        alt: "Screenshot",
        onSend: () => undefined,
        onCancel,
      }),
    );

    const stage = container.querySelector<HTMLElement>(
      'section[aria-label="Screenshot markup area"]',
    );

    act(() => {
      stage?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
