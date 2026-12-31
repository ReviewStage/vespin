// @vitest-environment jsdom

import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SideBundlesContext, sideBundles } from "./bundle-loader.js";
import {
  type ComposerTrigger,
  EDITOR_ROOT_SELECTOR,
  type MentionNode,
} from "./description-editor/contract.js";
import { descriptionEditor } from "./description-editor/index.js";
import { mountPromptEditor } from "./description-editor/prompt-editor.js";
import { messageFormatted } from "./message-clipboard.js";
import { PromptEditor } from "./prompt-editor.js";
import { installEditorLayout } from "./testing/composer.js";
import { withQueryClient } from "./testing/copy-feedback.js";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function pastePlain(target: HTMLElement | null, text: string, html = ""): void {
  const event = new Event("paste", { bubbles: true, cancelable: true });

  const flavors = new Map([
    ["text/plain", text],
    ["text/html", html],
  ]);

  Object.defineProperty(event, "clipboardData", {
    value: { getData: (type: string) => flavors.get(type) ?? "" },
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

  test.each([
    { editor: "prompt", mount: mountPromptEditor },
    { editor: "description", mount: descriptionEditor.mount },
  ])("the $editor editor pastes without formatting as the literal words", ({ mount }) => {
    const mention: MentionNode = { name: "Launch", target: "https://vespin.dev/stage/task/7" };

    const pasteInto = (text: string, html: string, shiftKey: boolean) => {
      const host = document.body.appendChild(document.createElement("div"));

      const handle = mount(host, {
        markdown: "",
        label: "Words",
        className: "test-words",
        editable: true,
        focus: false,
        onDraft: () => undefined,
        onFinish: () => undefined,
        mentions: {
          onTrigger: () => undefined,
          onKey: () => false,
          retarget: () => undefined,
          drawMention: () => () => undefined,
          pasted: (words: string) => (words === mention.target ? mention : undefined),
          namesChip: () => false,
          keyTargets: new Map(),
        },
      });

      const field = host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
      field?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "v", metaKey: true, shiftKey, bubbles: true }),
      );
      pastePlain(field, text, html);

      const drawn = {
        text: field?.textContent,
        formatted: field?.querySelector("strong, h2, li, [data-chip]") !== null,
      };

      handle.destroy();

      return drawn;
    };

    const html = "<p>Ship <strong>now</strong></p>";
    expect(pasteInto("Ship now", html, false)).toEqual({ text: "Ship now", formatted: true });
    expect(pasteInto("Ship now", html, true)).toEqual({ text: "Ship now", formatted: false });
    expect(pasteInto("**Ship** now", "", false).formatted).toBe(true);
    expect(pasteInto("**Ship** now", "", true)).toEqual({ text: "**Ship** now", formatted: false });
    expect(pasteInto(mention.target, "", false).formatted).toBe(true);
    expect(pasteInto(mention.target, "", true)).toEqual({ text: mention.target, formatted: false });
  });

  test("mounts masked and syncs external value, readOnly, and room", async () => {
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
    expect(prose?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();
    expect(prose?.querySelector("h2")?.textContent).toBe("Heading");

    await render("## Updated", true);
    expect(prose?.querySelector("h2")?.textContent).toBe("Updated");
    expect(prose?.getAttribute("contenteditable")).toBe("false");

    const press = (label: string) => {
      const button = container.querySelector<HTMLElement>(`button[aria-label="${label}"]`);
      expect(document.getElementById(button?.getAttribute("aria-controls") ?? "")).toBe(
        prose?.closest(".prompt-editor-host"),
      );
      act(() => button?.click());
    };

    press("More room");
    expect(container.querySelector(EDITOR_ROOT_SELECTOR)).toBe(prose);
    press("Less room");
    expect(container.querySelector('button[aria-label="More room"]')).not.toBeNull();
  });

  test("triggers @ mentions and / skills, chips known skills, and round-trips Markdown", () => {
    installEditorLayout();
    const host = document.body.appendChild(document.createElement("div"));
    let mentionTrigger: ComposerTrigger | undefined;
    let skillTrigger: ComposerTrigger | undefined;
    const drawnMentions: MentionNode[] = [];
    const drawnSkills: string[] = [];

    const initial =
      "## Sweep\n\nAsk [@Release manager](https://vespin.dev/stage/agent/rel-1) to run /triage, check `/triage` in code, and keep **/triage** bold.\n\n\nNext paragraph.";

    const handle = mountPromptEditor(host, {
      markdown: initial,
      label: "Prompt",
      className: "test-prompt",
      editable: true,
      onDraft: () => undefined,
      mentions: {
        onTrigger: (trigger) => {
          mentionTrigger = trigger;
        },
        drawMention: (element, mention) => {
          drawnMentions.push(mention);
          element.textContent = `@${mention.name}`;

          return () => undefined;
        },
        pasted: () => undefined,
        namesChip: () => false,
        keyTargets: new Map(),
      },
      skills: {
        skills: new Set(),
        onTrigger: (trigger) => {
          skillTrigger = trigger;
        },
        drawChip: (element, chip) => {
          drawnSkills.push(chip.name);
          element.textContent = `/${chip.name}`;

          return () => undefined;
        },
      },
    });

    expect(drawnMentions).toEqual([
      { name: "Release manager", target: "https://vespin.dev/stage/agent/rel-1" },
    ]);
    expect(drawnSkills).toEqual([]);
    expect(handle.markdown()).toBe(initial);

    handle.setSkills(new Set(["triage", "deploy"]));
    expect(drawnSkills).toEqual(["triage"]);
    expect(host.querySelectorAll('[data-chip="skill"]')).toHaveLength(1);
    expect(handle.markdown()).toBe(initial);

    const prose = host.querySelector<HTMLElement & { editor?: import("@tiptap/core").Editor }>(
      EDITOR_ROOT_SELECTOR,
    );

    expect(prose?.editor).toBeDefined();
    const editor = prose?.editor;

    if (editor === undefined) return;
    vi.spyOn(editor.view, "hasFocus").mockReturnValue(true);
    editor.commands.focus("end");
    editor.view.dispatch(editor.state.tr.insertText(" @lin"));
    expect(mentionTrigger?.query).toBe("lin");

    handle.retypeMention("linear");
    expect(mentionTrigger?.query).toBe("linear");

    handle.chooseMention({ name: "Linear", target: "mention://server/linear" });
    expect(handle.markdown()).toContain("[@Linear](mention://server/linear)");

    editor.view.dispatch(editor.state.tr.insertText("/dep"));
    expect(skillTrigger?.query).toBe("dep");

    handle.chooseSkill("deploy");
    expect(handle.markdown()).toContain("/deploy");
    expect(host.querySelectorAll('[data-chip="skill"]')).toHaveLength(2);

    editor.view.dispatch(editor.state.tr.insertText("@tri"));
    expect(mentionTrigger?.query).toBe("tri");

    handle.chooseSkillAtMention("triage");
    expect(host.querySelectorAll('[data-chip="skill"]')).toHaveLength(3);

    handle.destroy();
  });

  test("a formatted message copy pastes with its mention still a mention", () => {
    const host = document.body.appendChild(document.createElement("div"));

    const handle = mountPromptEditor(host, {
      markdown: "",
      label: "Instructions",
      className: "test-prompt",
      editable: true,
      onDraft: () => undefined,
      mentions: {
        onTrigger: () => undefined,
        drawMention: () => () => undefined,
        pasted: () => undefined,
        namesChip: () => false,
        keyTargets: new Map(),
      },
    });

    const words = "Ship **main** by [@Dec 23](mention://date/2026-12-23)";
    const { html, text } = messageFormatted(words, new Map());
    pastePlain(host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR), text, html);

    expect(handle.markdown().trim()).toBe(words);
    handle.destroy();
  });

  test("lets onKey intercept picker keys before onSave", () => {
    const host = document.body.appendChild(document.createElement("div"));
    const onSave = vi.fn();
    const onKey = vi.fn(() => true);

    const handle = mountPromptEditor(host, {
      markdown: "Hello",
      label: "Prompt",
      className: "test-prompt",
      editable: true,
      onDraft: () => undefined,
      onSave,
      onKey,
    });

    const prose = host.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);
    prose?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onKey).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    handle.destroy();
  });
});
