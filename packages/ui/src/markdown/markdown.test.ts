// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { Properties } from "hast";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, expect, test } from "vitest";
import { REPLAY_PRIVATE } from "../session-replay-marks.js";
import {
  MARKDOWN_LOOK,
  MARKDOWN_STEP,
  Markdown,
  type MarkdownProps,
  markdownStep,
  TaskBox,
} from "./markdown.js";
import { loadMarkdown } from "./markdown-load.js";
import { forgetMarkdownTrees } from "./markdown-trees.js";

const roots: Root[] = [];

beforeAll(() => loadMarkdown());

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

const asWritten = (words: string) => words;

function markup(props: MarkdownProps): string {
  return renderToStaticMarkup(createElement(Markdown, { plainWords: asWritten, ...props }));
}

type DrawnResult = { container: HTMLElement; root: Root };

function drawn(props: MarkdownProps): DrawnResult {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(Markdown, { plainWords: asWritten, ...props })));

  return { container, root };
}

function stamp(answer: () => string) {
  return (tree: { children: { type: string; properties?: Properties }[] }) => {
    for (const child of tree.children) {
      if (child.type === "element" && child.properties !== undefined) {
        child.properties.dataStamp = answer();
      }
    }
  };
}

test("a note draws its headings as paragraphs at their level, its pictures as their words, and raw HTML as text, a block of it a paragraph of its own", () => {
  const html = markup({
    look: MARKDOWN_LOOK.NOTE,
    words:
      "## Goal\n\n![a plan](https://example.com/a.png) and <b>bold</b>\n\n<details>More</details>",
  });

  assert.equal(
    html,
    '<div class="ui-markdown ui-markdown-flow ui-prose ph-mask"><p class="ui-markdown-heading" data-level="2">Goal</p>\n<p>a plan and &lt;b&gt;bold&lt;/b&gt;</p>\n<p>&lt;details&gt;More&lt;/details&gt;</p></div>',
  );
});

test("a document draws real headings and no root of its own", () => {
  const html = markup({ look: MARKDOWN_LOOK.DOCUMENT, words: "## What we collect\n\nWords." });
  assert.equal(html, "<h2>What we collect</h2>\n<p>Words.</p>");
});

test("a line draws its inline Markdown, and its blocks' words as one run, with no root or block of its own", () => {
  const html = markup({
    look: MARKDOWN_LOOK.INLINE,
    words: "Open **Domains**\n\n- add `a.example`\n- [ ] wait\n\n```\nverify\n```",
  });

  assert.equal(
    html,
    "Open <strong>Domains</strong>\n\nadd <code>a.example</code>\n wait\n\n<code>verify\n</code>",
  );
});

test("a transcript's line draws its blocks' words as one paragraph: no other block or break, a fence as its code", () => {
  const { container } = drawn({
    look: MARKDOWN_LOOK.TRANSCRIPT_LINE,
    words: "Open **Domains**  \nnow\n\n- add `a.example`\n- wait\n\n```\nverify\nit\n```",
  });

  assert.equal(container.querySelectorAll("p").length, 1);
  assert.equal(container.querySelector("ul, li, pre, br"), null);
  assert.equal(container.textContent, "Open Domains now add a.example wait verify it");
  assert.deepEqual(
    [...container.querySelectorAll("code")].map((node) => node.textContent),
    ["a.example", "verify it"],
  );
});

test.each([MARKDOWN_LOOK.TRANSCRIPT, MARKDOWN_LOOK.TRANSCRIPT_LINE, MARKDOWN_LOOK.NOTE])(
  "a %s's words are masked in session replay",
  (look) => {
    const { container } = drawn({ look, words: "Rotate the **vault** key." });
    const words = container.querySelector("strong");

    expect(words?.textContent).toBe("vault");
    expect(words?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();
  },
);

test("one step handed by two places draws with each place's own value", () => {
  const first = markup({
    look: MARKDOWN_LOOK.NOTE,
    words: "Words.",
    rehypePlugins: [markdownStep(stamp, () => "first")],
  });

  const second = markup({
    look: MARKDOWN_LOOK.NOTE,
    words: "Words.",
    rehypePlugins: [markdownStep(stamp, () => "second")],
  });

  assert.match(first, /data-stamp="first"/u);
  assert.match(second, /data-stamp="second"/u);
});

test("a note follows a new address rewriter for the same words", () => {
  const words = "[the spec](https://example.com/spec)";

  const { container, root } = drawn({
    look: MARKDOWN_LOOK.NOTE,
    words,
    urlTransform: (url) => url,
  });

  assert.equal(container.querySelector("a")?.getAttribute("href"), "https://example.com/spec");
  act(() =>
    root.render(
      createElement(Markdown, {
        plainWords: asWritten,
        look: MARKDOWN_LOOK.NOTE,
        words,
        urlTransform: () => "",
      }),
    ),
  );
  assert.equal(container.querySelector("a")?.getAttribute("href"), "");
});

test("words drawn again draw as they first did, their addresses rewritten once, in a note and a transcript", () => {
  const words = "[the spec](https://example.com/spec) ![a plan](https://example.com/a.png)";
  const urlTransform = (url: string) => `${url}?seen`;

  for (const look of [MARKDOWN_LOOK.NOTE, MARKDOWN_LOOK.TRANSCRIPT]) {
    const first = drawn({ look, words, urlTransform }).container.innerHTML;
    const again = drawn({ look, words, urlTransform }).container.innerHTML;

    assert.equal(again, first);
    assert.equal(again.match(/\?seen/gu)?.length, 1);
  }
});

test("a transcript draws a link its hardening refuses as the link's words alone, with nothing to press", () => {
  const { container } = drawn({
    look: MARKDOWN_LOOK.TRANSCRIPT,
    words: "See [@Nov 26](mention://date:noon/2026-11-26) and [run it](javascript:alert(1)).",
  });

  assert.equal(container.textContent, "See @Nov 26 and run it.");
  assert.equal(container.querySelector("a, button, [href], [role=link]"), null);
});

test("steps named by their mark draw as the steps they name: HTML parsed, then sanitized", () => {
  const { container } = drawn({
    look: MARKDOWN_LOOK.TRANSCRIPT,
    words: "Say <kbd>hi</kbd><img src=x onerror=alert(1)>",
    rehypePlugins: [
      MARKDOWN_STEP.HTML_PARSE,
      MARKDOWN_STEP.HTML_SANITIZE,
      MARKDOWN_STEP.HTML_HARDEN,
    ],
  });

  assert.equal(container.querySelector("kbd")?.textContent, "hi");
  assert.equal(container.querySelector("[onerror]"), null);
});

test("words drawn again are drawn from the tree kept until the trees are forgotten", () => {
  let answer = "first";
  const steps = [markdownStep(stamp, () => answer)];

  const draw = () =>
    markup({ look: MARKDOWN_LOOK.NOTE, words: "Kept words.", rehypePlugins: steps });

  assert.match(draw(), /data-stamp="first"/u);
  answer = "second";
  assert.match(draw(), /data-stamp="first"/u);
  forgetMarkdownTrees();
  assert.match(draw(), /data-stamp="second"/u);
});

test("a task box is named by its item, asks with its item's place in the words, and stands as written while its tick asks nothing", async () => {
  const asked: number[] = [];
  const words = "Steps:\n\n- [ ] Write the migration\n- [ ] Wire the row";

  const { container } = drawn({
    look: MARKDOWN_LOOK.NOTE,
    words,
    taskBox: ({ at, label, checked }) =>
      createElement(TaskBox, {
        label,
        checked,
        write: { run: () => asked.push(at), asked: undefined },
      }),
  });

  const boxes = [...container.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  assert.deepEqual(
    boxes.map((box) => box.getAttribute("aria-label")),
    ["Write the migration", "Wire the row"],
  );
  const second = boxes[1];
  assert.ok(second !== undefined, "each task item draws a box");
  await act(async () => second.click());
  assert.deepEqual(asked, [words.indexOf("- [ ] Wire")]);
  assert.equal(
    second.getAttribute("aria-checked"),
    "false",
    "a box whose tick asks nothing stands as written",
  );
});

test("a task box a reader cannot tick is the shared box, named by its item, ticked as written, and a press leaves it", async () => {
  const { container } = drawn({
    look: MARKDOWN_LOOK.NOTE,
    words: "- [x] Write the migration\n- [ ] Wire the row",
  });

  const boxes = [...container.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  assert.deepEqual(
    boxes.map((box) => [box.getAttribute("aria-label"), box.getAttribute("aria-checked")]),
    [
      ["Write the migration", "true"],
      ["Wire the row", "false"],
    ],
  );
  const first = boxes[0];
  assert.ok(first !== undefined, "each task item draws a box");
  await act(async () => first.click());
  assert.equal(first.getAttribute("aria-checked"), "true", "a press changes nothing");
});

test("words drawn from HTML ask a task box's tick by its place among the words' boxes and their count", async () => {
  const asked: [number, number][] = [];

  const { container } = drawn({
    look: MARKDOWN_LOOK.TRANSCRIPT,
    words:
      '<ul><li><input type="checkbox" disabled> Trigger review</li><li><input type="checkbox" disabled> Autofix</li></ul>',
    taskTick: ({ index, count, label, checked }) =>
      createElement(TaskBox, {
        label,
        checked,
        write: { run: () => asked.push([index, count]), asked: undefined },
      }),
  });

  const second = container.querySelector<HTMLElement>('[role="checkbox"][aria-label="Autofix"]');
  assert.ok(second !== null, "each task item draws a box");
  await act(async () => second.click());
  assert.deepEqual(asked, [[1, 2]]);
});

test("a quote opening on an alert's marker reads as that alert, its marker taken out, in a note and a transcript", () => {
  for (const look of [MARKDOWN_LOOK.NOTE, MARKDOWN_LOOK.TRANSCRIPT]) {
    const { container } = drawn({
      look,
      words:
        "> [!WARNING]\n> Mind the gap.\n\n> Plain quote.\n\n> [!NOTE] **not alone** on its line",
    });

    assert.deepEqual(
      [...container.querySelectorAll("[data-kind], blockquote")].map((quote) =>
        quote.textContent?.replaceAll(/\s+/gu, " ").trim(),
      ),
      ["Warning Mind the gap.", "Plain quote.", "[!NOTE] not alone on its line"],
      look,
    );
  }
});

test("a transcript's quote keeps each of its lines on a line of its own, as the words around it run on", () => {
  const { container } = drawn({
    look: MARKDOWN_LOOK.TRANSCRIPT,
    remarkPlugins: [MARKDOWN_STEP.TRANSCRIPT_REMARK],
    words: "Changes\nbelow:\n\n> Merged it:\n> • pinned\n> • select runs",
  });

  const [words, quote] = [container.querySelector("p"), container.querySelector("blockquote")];

  assert.equal(words?.querySelector("br"), null);
  assert.equal(quote?.querySelectorAll("br").length, 2);
  assert.equal(quote?.textContent?.trim(), "Merged it:\n• pinned\n• select runs");
});

test("typed words keep the indentation of each line they continue, in a quote as outside one", () => {
  const held = "\u00a0";

  const cases = [
    {
      words: "Ada:\n\tCan you set it up?\n\n> Bot:\n> \tI can.\n>   And soon.",
      shown: [
        `Ada:\n${held.repeat(4)}Can you set it up?`,
        `Bot:\n${held.repeat(4)}I can.\n${held.repeat(2)}And soon.`,
      ],
    },
    { words: "Ada:  \n\t`npm run fixture`", shown: [`Ada:\n${held.repeat(4)}npm run fixture`] },
    { words: "> `one\n> two`\n>   three", shown: [`one two\n${held.repeat(2)}three`] },
    { words: "> > Bot:\n>\t> Reply", shown: ["Bot:\nReply"] },
  ];

  for (const { words, shown } of cases) {
    const { container } = drawn({
      look: MARKDOWN_LOOK.TRANSCRIPT,
      remarkPlugins: [MARKDOWN_STEP.TRANSCRIPT_REMARK, MARKDOWN_STEP.LINE_BREAKS],
      words,
    });

    assert.deepEqual(
      [...container.querySelectorAll("p")].map((line) => line.textContent),
      shown,
      words,
    );
  }
});

test("words nested too deep to parse are drawn as plain text in every look, never parsed", () => {
  const words = `${">".repeat(8000)} **hi**`;

  for (const look of Object.values(MARKDOWN_LOOK)) {
    const html = markup({ look, words });
    assert.ok(html.includes(">&gt;&gt;"), look);
    assert.ok(html.includes("**hi**"), look);
    assert.ok(!html.includes("<blockquote"), look);
  }
});
