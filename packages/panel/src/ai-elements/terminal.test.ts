// @vitest-environment jsdom

import { TOOL_BLOCK } from "@repo/features/tool-call-block";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { ToolTerminal } from "./tool.js";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function drawn(running: boolean, printed: string | undefined): HTMLElement {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root?.render(
      createElement(ToolTerminal, {
        input: { kind: TOOL_BLOCK.COMMAND, text: "git push" },
        block: printed === undefined ? undefined : { kind: TOOL_BLOCK.TEXT, text: printed },
        errorText: undefined,
        running,
      }),
    ),
  );

  return host;
}

test("a running command says so until it has answered", () => {
  expect(drawn(true, undefined).querySelector("figcaption")?.textContent).toContain("Running");
  expect(drawn(false, "Done").querySelector("figcaption")?.textContent).not.toContain("Running");
});

test("a command's whole output is drawn, and session replay masks it", () => {
  const printed = Array.from({ length: 60 }, (_, line) => `line ${line}`).join("\n");
  const host = drawn(false, printed);

  expect(host.textContent).toContain(`$ git push\n${printed}`);

  for (const masked of host.querySelectorAll(`.${REPLAY_PRIVATE}`)) masked.remove();

  expect(host.textContent).toBe("Terminal");
});
