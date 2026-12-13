// @vitest-environment jsdom

import type { AgentAttachment } from "@repo/features/agent-wire";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AttachmentAnnotateProvider } from "./attachment-annotate.js";
import { AttachmentViewer } from "./attachment-viewer.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function render(element: ReactElement): HTMLElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(QueryClientProvider, { client }, element)));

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

describe("AttachmentViewer annotation", () => {
  test("hides Annotate when no annotation target is provided", () => {
    render(
      createElement(AttachmentViewer, {
        files: [{ name: "shot.png", mediaType: "image/png", url: PNG_DATA_URL }],
        at: 0,
        onAt: () => undefined,
        onClose: () => undefined,
      }),
    );

    const annotateButton = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent?.trim() === "Annotate",
    );

    expect(annotateButton).toBeUndefined();
  });

  test("toggles markup mode, sends annotated PNG with note, and closes viewer", async () => {
    mockCanvasComposite();
    const sent: Array<{ readonly attachment: AgentAttachment; readonly note: string }> = [];
    const onClose = vi.fn();

    render(
      createElement(
        AttachmentAnnotateProvider,
        {
          value: (attachment, note) => {
            sent.push({ attachment, note });
          },
        },
        createElement(AttachmentViewer, {
          files: [{ name: "shot.png", mediaType: "image/png", url: PNG_DATA_URL }],
          at: 0,
          onAt: () => undefined,
          onClose,
        }),
      ),
    );

    const annotateButton = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent?.trim() === "Annotate",
    );

    expect(annotateButton).toBeDefined();

    act(() => annotateButton?.click());

    const stage = document.querySelector<HTMLElement>(
      'section[aria-label="Screenshot markup area"]',
    );

    expect(stage).not.toBeNull();

    if (stage === null) return;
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

    const img = stage.querySelector<HTMLImageElement>("img");

    if (img !== null) {
      Object.defineProperty(img, "naturalWidth", { value: 800, configurable: true });
      Object.defineProperty(img, "naturalHeight", { value: 400, configurable: true });
    }

    act(() => {
      stage.dispatchEvent(pointerEvent("pointerdown", 40, 20));
      stage.dispatchEvent(pointerEvent("pointermove", 200, 120));
      stage.dispatchEvent(pointerEvent("pointerup", 200, 120));
    });

    const field = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Note for annotated screenshot"]',
    );

    expect(field).not.toBeNull();

    if (field !== null) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      act(() => {
        setter?.call(field, "Tighten this spacing");
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }

    const sendButton = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent?.trim() === "Send",
    );

    expect(sendButton?.disabled).toBe(false);

    await act(async () => {
      sendButton?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(sent.length).toBe(1);
    expect(sent[0]?.note).toBe("Tighten this spacing");
    expect(sent[0]?.attachment.name).toBe("shot-annotated.png");
    expect(sent[0]?.attachment.mediaType).toBe("image/png");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
