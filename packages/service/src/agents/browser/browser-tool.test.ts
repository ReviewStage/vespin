import { it } from "@effect/vitest";
import { getTestDB } from "@repo/database/testing";
import {
  BROWSER_AGENT_ACTION,
  type BrowserAgentActionName,
} from "@repo/features/browser-agent-actions";
import type { WireRecord, WireValue } from "@repo/wire";
import { Effect, Layer } from "effect";
import { expect } from "vitest";
import { AgentBrowser, BROWSER_UNREACHABLE, BrowserUnreachable } from "./agent-browser.js";
import { BROWSER_TOOL_REFUSAL, type BrowserToolResult, runBrowserTool } from "./browser-tool.js";

const CALL = {
  browserSession: "wrun_browser_tool_input",
  conversationId: "conversation-1",
  transcript: { userId: "user-1", conversationId: "conversation-1" },
};

const UNSUPPORTED = Layer.mock(AgentBrowser)({
  connect: () => Effect.fail(new BrowserUnreachable({ reason: BROWSER_UNREACHABLE.UNSUPPORTED })),
});

const TAB = { tab: "docs" };

const VALID = {
  [BROWSER_AGENT_ACTION.LIST]: {},
  [BROWSER_AGENT_ACTION.OPEN]: { name: "docs", url: "http://localhost:3000/" },
  [BROWSER_AGENT_ACTION.NAVIGATE]: { ...TAB, url: "https://example.com/" },
  [BROWSER_AGENT_ACTION.BACK]: TAB,
  [BROWSER_AGENT_ACTION.FORWARD]: TAB,
  [BROWSER_AGENT_ACTION.CLICK]: { ...TAB, target: { x: 10, y: 20 } },
  [BROWSER_AGENT_ACTION.TYPE]: { ...TAB, text: "hello", target: { focused: true } },
  [BROWSER_AGENT_ACTION.SELECT]: { ...TAB, ref: "e2", option: "Blue" },
  [BROWSER_AGENT_ACTION.KEY]: { ...TAB, key: "Enter", modifiers: ["shift"] },
  [BROWSER_AGENT_ACTION.SCROLL]: { ...TAB, by: { deltaX: 0, deltaY: 400 } },
  [BROWSER_AGENT_ACTION.WAIT]: { ...TAB, ref: "e3", timeoutMs: 500 },
  [BROWSER_AGENT_ACTION.SCREENSHOT]: TAB,
  [BROWSER_AGENT_ACTION.SNAPSHOT]: TAB,
  [BROWSER_AGENT_ACTION.CONSOLE]: TAB,
  [BROWSER_AGENT_ACTION.CLOSE]: TAB,
  [BROWSER_AGENT_ACTION.RECORD]: {},
  [BROWSER_AGENT_ACTION.MARK]: { kind: "step", text: "Sign in", note: "the form" },
  [BROWSER_AGENT_ACTION.STOP_RECORDING]: { caption: "The sign-in flow" },
} as const satisfies Record<BrowserAgentActionName, WireRecord>;

const MISPLACED = {
  [BROWSER_AGENT_ACTION.LIST]: { tab: "docs" },
  [BROWSER_AGENT_ACTION.OPEN]: { tab: "docs" },
  [BROWSER_AGENT_ACTION.NAVIGATE]: { name: "docs" },
  [BROWSER_AGENT_ACTION.BACK]: { url: "https://example.com/" },
  [BROWSER_AGENT_ACTION.FORWARD]: { target: { ref: "e1" } },
  [BROWSER_AGENT_ACTION.CLICK]: { text: "hello" },
  [BROWSER_AGENT_ACTION.TYPE]: { by: { ref: "e1" } },
  [BROWSER_AGENT_ACTION.SELECT]: { modifiers: ["alt"] },
  [BROWSER_AGENT_ACTION.KEY]: { timeoutMs: 100 },
  [BROWSER_AGENT_ACTION.SCROLL]: { target: { ref: "e1" } },
  [BROWSER_AGENT_ACTION.WAIT]: { option: "Blue" },
  [BROWSER_AGENT_ACTION.SCREENSHOT]: { text: "hello" },
  [BROWSER_AGENT_ACTION.SNAPSHOT]: { ref: "e1" },
  [BROWSER_AGENT_ACTION.CONSOLE]: { key: "a" },
  [BROWSER_AGENT_ACTION.CLOSE]: { caption: "Closed" },
  [BROWSER_AGENT_ACTION.RECORD]: { caption: "The flow" },
  [BROWSER_AGENT_ACTION.MARK]: { tab: "docs" },
  [BROWSER_AGENT_ACTION.STOP_RECORDING]: { note: "the form" },
} as const satisfies Record<BrowserAgentActionName, WireRecord>;

const ACTIONS = Object.values(BROWSER_AGENT_ACTION);

function reasonOf(result: BrowserToolResult): string {
  return "reason" in result ? result.reason : "";
}

function run(actions: readonly WireValue[]) {
  return Effect.map(runBrowserTool(CALL, { actions }), reasonOf);
}

it.layer(Layer.mergeAll(getTestDB(), UNSUPPORTED))("the browser tool's input", (it) => {
  it.effect("takes every action with its own fields to the browser", () =>
    Effect.gen(function* () {
      const reached = yield* Effect.forEach(ACTIONS, (action) =>
        run([{ action, ...VALID[action] }]),
      );

      expect(reached).toEqual(ACTIONS.map(() => BROWSER_TOOL_REFUSAL.UNSUPPORTED));
    }),
  );

  it.effect("refuses a field that belongs to another action, naming it, for every action", () =>
    Effect.gen(function* () {
      const refused = yield* Effect.forEach(ACTIONS, (action) =>
        run([
          { action: BROWSER_AGENT_ACTION.LIST },
          { action, ...VALID[action], ...MISPLACED[action] },
        ]),
      );

      expect(refused).toEqual(
        ACTIONS.map((action) => {
          const [field] = Object.keys(MISPLACED[action]);

          return expect.stringMatching(
            new RegExp(
              `^Not run: at actions\\.1, ${action} takes no \`${field}\`\\. ${action} `,
              "u",
            ),
          );
        }),
      );
    }),
  );

  it.effect(
    "refuses an action missing a field it needs, or a target of another action's shape",
    () =>
      Effect.gen(function* () {
        const missing = yield* run([{ action: BROWSER_AGENT_ACTION.CLICK, tab: "docs" }]);

        const pointTyped = yield* run([
          { action: BROWSER_AGENT_ACTION.TYPE, tab: "docs", text: "hi", target: { x: 1, y: 2 } },
        ]);

        const chapterNote = yield* run([
          { action: BROWSER_AGENT_ACTION.MARK, kind: "chapter", text: "Setup", note: "the form" },
        ]);

        const sameName = yield* run([
          { action: BROWSER_AGENT_ACTION.OPEN, name: "docs", url: "https://example.com/" },
          { action: BROWSER_AGENT_ACTION.OPEN, name: "docs", url: "https://example.org/" },
        ]);

        expect({ missing, pointTyped, chapterNote, sameName }).toEqual({
          missing:
            "Not run: at actions.0, click needs `target`. click takes `tab` and `target` ({ref} or {x, y}), and no other field.",
          pointTyped: expect.stringMatching(
            /^Not run: the input did not read at actions\.0\.target.* type takes `tab`, `text`, and `target` \(\{ref\} or \{focused: true\}\), and no other field\.$/u,
          ),
          chapterNote: expect.stringMatching(
            /a chapter mark takes no `note`, only a step mark does/u,
          ),
          sameName: "Not run: each open in one call names its own new tab.",
        });
      }),
  );
});
