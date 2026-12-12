// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SideBundlesContext, sideBundles } from "./bundle-loader.js";
import { EDITOR_ROOT_SELECTOR } from "./description-editor/contract.js";
import { descriptionEditor } from "./description-editor/index.js";
import { mountPromptEditor } from "./description-editor/prompt-editor.js";
import { PromptEditor } from "./prompt-editor.js";
import { withQueryClient } from "./testing/copy-feedback.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function pastePlain(target: HTMLElement | null, text: string): void {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (type: string) => (type === "text/plain" ? text : "") },
  });
  target?.dispatchEvent(event);
}

describe("PromptEditor", () => {
  test("round-trips Markdown, saves on Mod+S/Mod+Enter, and leaves Enter as newline", () => {
    const host = document.body.appendChild(document.createElement("div"));
    const onSave = vi.fn();

    const sample =
      "## Ownership\n\nOwn **releases** with `pnpm check`.\n\n- Check blockers\n\n```bash\npnpm check\n```";

    const handle = mountPromptEditor(host, {
      markdown: sample,
      label: "Instructions",
      className: "test-prompt",
      editable: true,
      onDraft: () => undefined,
      onSave,
    });

    expect(handle.markdown()).toBe(sample);
    const prose = host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
    prose?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(onSave).not.toHaveBeenCalled();

    prose?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true }),
    );
    prose?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onSave).toHaveBeenCalledTimes(2);
    handle.destroy();
  });

  test("enforces maxLength on edits, allows external replace, and drops blank-only ends", () => {
    const host = document.body.appendChild(document.createElement("div"));

    const handle = mountPromptEditor(host, {
      markdown: "12345",
      label: "Instructions",
      className: "test-prompt",
      editable: true,
      maxLength: 5,
      onDraft: () => undefined,
    });

    pastePlain(host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR), "## Over limit");
    expect(handle.markdown()).toBe("12345");

    handle.replace("1234567890");
    expect(handle.markdown()).toBe("1234567890");

    handle.replace("");
    const prose = host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
    prose?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(handle.markdown().trim()).toBe("");
    handle.destroy();
  });

  test("delegates plain-text paste to onPasteText when intercepted", () => {
    const host = document.body.appendChild(document.createElement("div"));
    const pasted: string[] = [];

    const handle = mountPromptEditor(host, {
      markdown: "",
      label: "Instructions",
      className: "test-prompt",
      editable: true,
      onDraft: () => undefined,
      onPasteText: (words) => {
        pasted.push(words);

        return true;
      },
    });

    pastePlain(
      host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR),
      "---\nname: demo\n---\n\n## Body",
    );
    expect(pasted).toEqual(["---\nname: demo\n---\n\n## Body"]);
    expect(handle.markdown()).toBe("");
    handle.destroy();
  });

  test("mounts inside ReplayMask and syncs external value and readOnly", async () => {
    const container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);

    const render = (value: string, readOnly = false) =>
      act(async () => {
        root?.render(
          withQueryClient(
            createElement(
              SideBundlesContext.Provider,
              {
                value: sideBundles({ descriptionEditor: () => Promise.resolve(descriptionEditor) }),
              },
              createElement(PromptEditor, {
                value,
                onChange: () => undefined,
                label: "Instructions",
                placeholder: "Write instructions",
                readOnly,
              }),
            ),
          ),
        );
        await Promise.resolve();
      });

    await render("## Heading\n\nBody");
    await render("## Heading\n\nBody");

    const prose = container.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
    expect(prose?.closest("[data-replay-mask]")).not.toBeNull();
    expect(prose?.querySelector("h2")?.textContent).toBe("Heading");

    await render("## Updated", true);
    expect(prose?.querySelector("h2")?.textContent).toBe("Updated");
    expect(prose?.getAttribute("contenteditable")).toBe("false");
  });
});
