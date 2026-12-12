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

describe("mountPromptEditor", () => {
  test("round-trips headings, inline marks, lists, blockquotes, and fenced code blocks", () => {
    const host = document.body.appendChild(document.createElement("div"));

    const sample = [
      "## Ownership",
      "",
      "Own **release readiness** with *care* and `pnpm check:affected`.",
      "",
      "- Check open blockers",
      "- Coordinate breaking changes",
      "",
      "> Keep prompts concise.",
      "",
      "```bash",
      "pnpm check:affected",
      "```",
    ].join("\n");

    const handle = mountPromptEditor(host, {
      markdown: sample,
      label: "Instructions",
      className: "test-prompt",
      editable: true,
      onDraft: () => undefined,
    });

    expect(host.querySelector("h2")?.textContent).toBe("Ownership");
    expect(host.querySelector("strong")?.textContent).toBe("release readiness");
    expect(host.querySelector("em")?.textContent).toBe("care");
    expect(host.querySelector("code")?.textContent).toBe("pnpm check:affected");
    expect(host.querySelectorAll("ul li")).toHaveLength(2);
    expect(host.querySelector("blockquote")?.textContent).toContain("Keep prompts concise.");
    expect(host.querySelector("pre code")?.textContent).toBe("pnpm check:affected");
    expect(handle.markdown()).toBe(sample);

    handle.destroy();
  });

  test("triggers onSave on Mod+S and Mod+Enter, and leaves Enter as newline", () => {
    const host = document.body.appendChild(document.createElement("div"));
    const onSave = vi.fn();

    const handle = mountPromptEditor(host, {
      markdown: "First line",
      label: "Instructions",
      className: "test-prompt",
      editable: true,
      onDraft: () => undefined,
      onSave,
    });

    const prose = host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
    expect(prose).not.toBeNull();

    prose?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(onSave).not.toHaveBeenCalled();

    prose?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true }),
    );
    expect(onSave).toHaveBeenCalledTimes(1);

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

  test("enforces maxLength on edits while allowing external replace", () => {
    const host = document.body.appendChild(document.createElement("div"));
    const drafts: string[] = [];

    const handle = mountPromptEditor(host, {
      markdown: "12345",
      label: "Instructions",
      className: "test-prompt",
      editable: true,
      maxLength: 5,
      onDraft: (next) => drafts.push(next),
    });

    const prose = host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
    const paste = new Event("paste", { bubbles: true, cancelable: true });

    Object.defineProperty(paste, "clipboardData", {
      value: {
        getData: (type: string) => (type === "text/plain" ? "## Extra heading" : ""),
      },
    });

    prose?.dispatchEvent(paste);
    expect(handle.markdown()).toBe("12345");

    handle.replace("1234567890");
    expect(handle.markdown()).toBe("1234567890");
    expect(drafts).toEqual([]);

    handle.destroy();
  });

  test("serializes blank-only paragraphs as empty string", () => {
    const host = document.body.appendChild(document.createElement("div"));

    const handle = mountPromptEditor(host, {
      markdown: "",
      label: "Instructions",
      className: "test-prompt",
      editable: true,
      onDraft: () => undefined,
    });

    const prose = host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
    prose?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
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

    const prose = host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
    const event = new Event("paste", { bubbles: true, cancelable: true });

    Object.defineProperty(event, "clipboardData", {
      value: {
        getData: (type: string) => (type === "text/plain" ? "---\nname: demo\n---\n\n## Body" : ""),
      },
    });

    prose?.dispatchEvent(event);
    expect(pasted).toEqual(["---\nname: demo\n---\n\n## Body"]);
    expect(handle.markdown()).toBe("");

    handle.destroy();
  });
});

describe("PromptEditor", () => {
  test("mounts TipTap Markdown editor inside ReplayMask and syncs external value", async () => {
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

    await render("## Heading\n\nBody text");
    await render("## Heading\n\nBody text");

    const prose = container.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
    expect(prose).not.toBeNull();
    expect(prose?.closest("[data-replay-mask]")).not.toBeNull();
    expect(prose?.querySelector("h2")?.textContent).toBe("Heading");
    expect(prose?.getAttribute("contenteditable")).toBe("true");

    await render("## Updated", true);
    expect(prose?.querySelector("h2")?.textContent).toBe("Updated");
    expect(prose?.getAttribute("contenteditable")).toBe("false");
  });
});
