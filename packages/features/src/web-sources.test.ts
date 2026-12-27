import type { WireValue } from "@repo/wire";
import { TOOL_PART_STATE, toolPartType } from "@repo/wire/ui-messages";
import { describe, expect, it } from "vitest";
import { type AgentPart, agentPart } from "./agent-parts.js";
import { CLAUDE_CODE_TOOL, CODEX_TOOL, CURSOR_TOOL } from "./agent-tools.js";
import { citedSourcesOf, sourceOfLink, turnSourcesOf } from "./web-sources.js";

const GUIDE = { title: 'The "Effect" guide', url: "https://effect.website/docs/guide/" };
const NEWS = { title: "News", url: "https://news.test/a" };

function call(tool: string, output: WireValue, input: WireValue = {}): AgentPart {
  return agentPart({
    type: toolPartType(tool),
    toolCallId: "call",
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input,
    output,
  });
}

const words = (text: string): AgentPart => agentPart({ type: "text", text });

describe("turnSourcesOf", () => {
  it.each<[string, AgentPart]>([
    [
      "Claude Code's words",
      call(
        CLAUDE_CODE_TOOL.WEB_SEARCH,
        `Web search results for query: "effect"\n\nLinks: ${JSON.stringify([GUIDE, NEWS])}\n\nEffect is a library.`,
      ),
    ],
    [
      "Codex's results",
      call(CODEX_TOOL.WEB_SEARCH, { query: "effect", action: null, results: [GUIDE, NEWS] }),
    ],
    [
      "Cursor's references",
      call(CURSOR_TOOL.WEB_SEARCH, {
        references: [GUIDE, NEWS].map(({ title, url }) => ({ url, title, chunk: "…" })),
      }),
    ],
  ])("reads each page a search answered from %s", (_, part) => {
    expect(turnSourcesOf([part])).toEqual([GUIDE, NEWS]);
  });

  it("holds a page once, by the name the search gave it, and a fetched page by its address", () => {
    const parts = [
      call(CLAUDE_CODE_TOOL.WEB_FETCH, "…", { url: "https://effect.website/docs/guide" }),
      call(CLAUDE_CODE_TOOL.WEB_FETCH, "…", { url: "https://other.test/b" }),
      call(CLAUDE_CODE_TOOL.WEB_SEARCH, `Links: ${JSON.stringify([GUIDE])}`),
    ];

    expect(turnSourcesOf(parts)).toEqual([
      GUIDE,
      { title: "other.test/b", url: "https://other.test/b" },
    ]);
  });

  it("leaves out an address no browser opens", () => {
    const local = { title: "Local", url: "file:///etc/hosts" };

    expect(turnSourcesOf([call(CLAUDE_CODE_TOOL.WEB_SEARCH, JSON.stringify([local]))])).toEqual([]);
  });
});

it("a link to a section of a source is that source", () => {
  expect(sourceOfLink([GUIDE], "https://effect.website/docs/guide#layers")).toEqual(GUIDE);
  expect(sourceOfLink([GUIDE], "https://effect.website/docs")).toBeUndefined();
});

it.each([
  ["See [the guide](https://effect.website/docs/guide#layers).", [GUIDE]],
  ["See https://news.test/a.", [NEWS]],
  ["Run `curl https://news.test/a` or:\n\n```sh\ncurl https://news.test/a\n```", []],
  ["See https://news.test/about and https://news.test/a/b.", []],
])("%s cites only the sources it links to", (text, cited) => {
  expect(citedSourcesOf([GUIDE, NEWS], [words(text)])).toEqual(cited);
});
