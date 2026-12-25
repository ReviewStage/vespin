// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { TOOL_CALL_STATUS, ToolCallCard, ToolCallGroup } from "../../index.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { VISUALLY_HIDDEN_CLASS } from "../visually-hidden/visually-hidden.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

const copy = (): Promise<void> => Promise.resolve();
const icon = createElement("span", null, "•");

function liveRegions(container: Element): Element[] {
  return [...container.querySelectorAll('[role="status"][aria-live="polite"]')];
}

test("ToolCallCard announces status transitions in a visually hidden polite live region", () => {
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);

  const draw = (
    status: (typeof TOOL_CALL_STATUS)[keyof typeof TOOL_CALL_STATUS] | undefined,
    options?: { name?: string | undefined; error?: string | undefined },
  ) =>
    act(() =>
      root?.render(
        createElement(ToolCallCard, {
          name: options && "name" in options ? options.name : "Read",
          icon,
          status,
          error: options?.error,
          copy,
        }),
      ),
    );

  draw(TOOL_CALL_STATUS.RUNNING);
  const [region] = liveRegions(container);
  expect(region).toBeDefined();
  expect(region?.classList.contains(VISUALLY_HIDDEN_CLASS)).toBe(true);
  expect(region?.getAttribute("aria-atomic")).toBe("true");
  expect(region?.textContent).toBe("Read running");

  draw(TOOL_CALL_STATUS.SUCCESS);
  expect(liveRegions(container)[0]).toBe(region);
  expect(region?.textContent).toBe("Read finished");

  draw(TOOL_CALL_STATUS.ERROR, { error: "Timed out" });
  expect(liveRegions(container)[0]).toBe(region);
  expect(region?.textContent).toBe("Read failed: Timed out");
  expect(region?.querySelector(`.${REPLAY_PRIVATE}`)?.textContent).toBe("Timed out");

  draw(TOOL_CALL_STATUS.ERROR);
  expect(region?.textContent).toBe("Read failed");

  draw(TOOL_CALL_STATUS.RUNNING, { name: undefined });
  expect(region?.textContent).toBe("Running");

  draw(TOOL_CALL_STATUS.SUCCESS, { name: undefined });
  expect(region?.textContent).toBe("Finished");

  draw(TOOL_CALL_STATUS.ERROR, { name: undefined, error: "Permission denied" });
  expect(region?.textContent).toBe("Failed: Permission denied");

  draw(undefined);
  expect(region?.textContent).toBe("");
});

test("ToolCallGroup announces running and finished counts politely outside details", () => {
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);

  const draw = (running: boolean, count: number) =>
    act(() =>
      root?.render(
        createElement(ToolCallGroup, {
          label: `${count} tool calls`,
          running,
          calls: Array.from({ length: count }, () => ({
            icon,
            status: running ? TOOL_CALL_STATUS.RUNNING : TOOL_CALL_STATUS.SUCCESS,
            startedAt: undefined,
          })),
          children: createElement("div", null, "call"),
        }),
      ),
    );

  draw(true, 2);
  const [region] = liveRegions(container);
  expect(region).toBeDefined();
  expect(region?.classList.contains(VISUALLY_HIDDEN_CLASS)).toBe(true);
  expect(region?.getAttribute("aria-atomic")).toBe("true");
  expect(region?.closest("details")).toBeNull();
  expect(region?.textContent).toBe("Using tools…");

  draw(false, 2);
  expect(liveRegions(container)[0]).toBe(region);
  expect(region?.textContent).toBe("Used 2 tools");

  draw(false, 1);
  expect(liveRegions(container)[0]).toBe(region);
  expect(region?.textContent).toBe("Used 1 tool");
});

test("already-settled ToolCallCard and ToolCallGroup stay silent on initial mount", () => {
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);

  act(() =>
    root?.render(
      createElement(ToolCallGroup, {
        label: "1 tool call",
        running: false,
        calls: [{ icon, status: TOOL_CALL_STATUS.SUCCESS, startedAt: undefined }],
        children: createElement(ToolCallCard, {
          name: "Read",
          icon,
          status: TOOL_CALL_STATUS.SUCCESS,
          copy,
        }),
      }),
    ),
  );

  for (const region of liveRegions(container)) {
    expect(region.textContent).toBe("");
  }
});
