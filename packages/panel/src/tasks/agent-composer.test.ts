// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE, type AgentAgentAnswer } from "@repo/features/agent-view";
import { AGENT_BOUNDS, AGENT_STATUS, type AgentTranscriptMessage } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { formatCount } from "@repo/features/number-format";
import {
  REPOSITORY_UNREACHED,
  type RepositoryUnreached,
} from "@repo/features/repository-reach-wire";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import type { SkillOption } from "@repo/features/skill-mention";
import { TASK_SKILL_SOURCE } from "@repo/features/task-wire";
import { pasteCutWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { MICROPHONE_STATUS } from "@repo/settings/microphone";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { Effect } from "effect";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { installShownFailureReporter } from "../failure-report.js";
import { OpenSettingsProvider } from "../open-settings.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  pasteInComposer,
  pressInComposer,
  QUIET_COMPOSER,
  typeInComposer,
} from "../testing/composer.js";
import { testQueryClientNow, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { restOn } from "../testing/hint-rest.js";
import { outboxed, resetOutbox, unsendOutbox, useOutbox } from "../testing/outbox.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { AgentComposer } from "./agent-composer.js";
import { type RepositoryRemedyDoors, RepositoryRemedyProvider } from "./repository-remedy.js";
import type { SkillSource } from "./skill-picker.js";
import { type MessageSender, useAgentComposer } from "./use-agent-composer.js";
import type { AgentModelControl } from "./use-agent-model.js";

// Each test's host starts with no message on its way.
beforeEach(resetOutbox);

/**
 * The agent's message box as the developer works it, on the editor bundle's
 * editor: typing reaches the draft, Enter sends it and the box empties, a
 * message refused for what is mended elsewhere offers that remedy under the
 * box and sends the same line again once it lands, an input method's Enter
 * sends nothing, the box takes the caret as it opens and gives it up on
 * Escape, a `/` opens the repository's skills and a pick writes its chip,
 * and a dictation's words land where the caret stood as it began.
 */

const SKILLS: readonly SkillOption[] = [
  {
    name: "release",
    description: "Use to cut a release.",
    source: TASK_SKILL_SOURCE.REPOSITORY,
    path: ".agents/skills/release/SKILL.md",
  },
  {
    name: "deploy",
    description: "Use to deploy the web.",
    source: TASK_SKILL_SOURCE.REPOSITORY,
    path: ".agents/skills/deploy/SKILL.md",
  },
];

const reading: SkillSource = () => Promise.resolve({ skills: SKILLS });

/** A model chip's control, its choice changed nowhere. */
const MODEL: AgentModelControl = {
  choice: { model: "anthropic/claude-opus-5.5", effort: "high" },
  note: undefined,
  choose: () => undefined,
};

const ignore = () => undefined;

const roots: Root[] = [];

// Landed before any box renders, as the panel lands it after its first paint.
beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
}

/** The box on the composer's own control, its sends answered by `sender`. */
function Box({
  sender,
  messages = [],
  skills = reading,
  onClear,
  startsGoal,
  model,
  talksIn,
}: {
  sender: MessageSender;
  /** The task the box's agent works on, where the box calls its agent, as an agent's tab's does. */
  talksIn?: string;
  skills?: SkillSource;
  /** What `/clear` does, where the box runs commands. */
  onClear?: () => Promise<boolean>;
  /** Whether the box starts an agent whose first message may set its goal, as New task's does. */
  startsGoal?: boolean;
  /** The model chip's control, which `/model` opens; none where the box draws no chip. */
  model?: AgentModelControl;
  /** The transcript as the tab reads it, which a sent line is read back from. */
  messages?: readonly AgentTranscriptMessage[];
}): ReactNode {
  const composer = useAgentComposer({
    sending: useOutbox("agent-1"),
    unsend: unsendOutbox,
    agentId: "agent-1",
    taskId: "plan-1",
    messages,
    send: outboxed(sender),
  });

  return createElement(
    "div",
    null,
    createElement(AgentComposer, {
      ...QUIET_COMPOSER,
      composer,
      skills,
      onClear,
      startsGoal,
      model,
      agentId: talksIn === undefined ? undefined : "agent-1",
      talksIn,
    }),
    // What Continue would carry, as the tab hands it on.
    createElement("output", { "data-unsent": composer.unsent().words }),
  );
}

/** The box mounted, every message it sends written down and answered by `answer`. */
async function mounted(
  answer: () => Promise<AgentAgentAnswer> = () => new Promise(ignore),
  options: {
    readonly skills?: SkillSource;
    readonly onClear?: () => Promise<boolean>;
    readonly startsGoal?: boolean;
    readonly model?: AgentModelControl;
    readonly talksIn?: string;
  } = {},
) {
  const sent: { text: string; clientKey: string }[] = [];

  const sender: MessageSender = (_agentId, { text, clientKey }) => {
    sent.push({ text, clientKey });

    return answer();
  };

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(withQueryClient(createElement(Box, { sender, ...options }))));
  await settle();

  return {
    container,
    sent,
    /** The words the box's editor shows. */
    shown: () => composerEditor(container).textContent,
    button: (label: string) =>
      container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`),
  };
}

test("the box takes the caret as it opens, Enter sends what was typed, and the box empties and keeps the caret before the send answers", async () => {
  const box = await mounted();
  assert.equal(document.activeElement, composerEditor(box.container));
  assert.equal(box.button("Send")?.disabled, true, "an empty box sends nothing");

  typeInComposer(box.container, "Fix the bug");
  assert.equal(box.button("Send")?.disabled, false);
  pressInComposer(box.container, "Enter");
  await settle();

  assert.deepEqual(
    box.sent.map((each) => each.text),
    ["Fix the bug"],
  );
  assert.equal(box.shown(), "");
  assert.equal(
    composerEditor(box.container).getAttribute("aria-disabled"),
    null,
    "the box takes words while the message is out",
  );
  assert.equal(document.activeElement, composerEditor(box.container), "and keeps the caret");
  typeInComposer(box.container, "and the next one");
  assert.equal(box.shown(), "and the next one");
});

test("a message sent after the box's agent changed goes to the agent it shows now, not the one it was first drawn for", async () => {
  const sentTo: string[] = [];

  const sender: MessageSender = (agentId) => {
    sentTo.push(agentId);

    return new Promise(ignore);
  };

  function BoxOf({ agentId }: { agentId: string }): ReactNode {
    const composer = useAgentComposer({
      sending: useOutbox(agentId),
      unsend: unsendOutbox,
      agentId,
      taskId: "plan-1",
      messages: [],
      send: outboxed(sender),
    });

    return createElement(AgentComposer, { ...QUIET_COMPOSER, composer, skills: undefined });
  }

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(withQueryClient(createElement(BoxOf, { agentId: "agent-1" }))));
  await settle();
  // The same box, drawn again for the agent the tab shows now, as a tab moved to another agent is.
  await act(async () => root.render(withQueryClient(createElement(BoxOf, { agentId: "agent-2" }))));
  await settle();

  typeInComposer(container, "Fix the bug");
  pressInComposer(container, "Enter");
  await settle();

  assert.deepEqual(sentTo, ["agent-2"]);
});

test("a paste past the box's cap and too large for a file is cut to the room left and the note says so, until the words change", async () => {
  const box = await mounted();
  const cap = AGENT_BOUNDS.MAX_MESSAGE_CHARS;
  const note = () => box.container.querySelector(".ui-composer-foot-note")?.textContent;
  assert.equal(note(), undefined);

  // Note that this runs a few seconds, because only words past a text file's 3 MB bound stay words to be cut.
  pasteInComposer(box.container, "x".repeat(AGENT_BOUNDS.MAX_TEXT_BYTES + 1));
  assert.equal(box.shown().length, cap, "the box holds what fits");
  assert.equal(note()?.includes(pasteCutWords(cap)), true, "and says the rest was cut");

  const editor = composerEditor(box.container).editor;
  assert.ok(editor, "the editor is running");
  act(() => {
    editor.view.dispatch(editor.state.tr.delete(1, 2));
  });
  assert.equal(note(), undefined, "the note goes once the words change again");
});

test("a long paste lands as a text file's chip where it was pasted, and the box keeps none of its words", async () => {
  const box = await mounted();
  const log = Array.from({ length: 40 }, (_, line) => `error ${String(line)}`).join("\n");
  pasteInComposer(box.container, log);
  await settle();
  assert.equal(box.shown().includes("error"), false, "the words stay out of the box");
  const chip = box.button("Open Pasted text 1.txt") ?? assert.fail("the paste stands as a chip");
  assert.ok(composerEditor(box.container).contains(chip), "the chip stands in the words");
});

test("a paste that fits the cap says nothing of a cut", async () => {
  const box = await mounted();
  pasteInComposer(box.container, "x".repeat(1000));
  assert.equal(box.shown().length, 1000);
  assert.equal(box.container.querySelector(".ui-composer-foot-note"), null);
});

test("the length counter stands from four fifths of the cap and not before", async () => {
  const box = await mounted();
  const cap = AGENT_BOUNDS.MAX_MESSAGE_CHARS;
  const counter = () => box.container.querySelector(".ui-length-counter")?.textContent;

  typeInComposer(box.container, "x".repeat(cap * 0.8 - 1));
  assert.equal(counter(), undefined);
  typeInComposer(box.container, "x");
  assert.equal(counter(), `${formatCount(cap * 0.8)}/${formatCount(cap)}`);
});

test("words selected raise the format toolbar, its marks alone, and a message bolded from it is sent as its Markdown", async () => {
  const box = await mounted();
  typeInComposer(box.container, "Ship it now");
  const editor = composerEditor(box.container).editor ?? assert.fail("the editor is running");

  act(() => {
    editor.commands.setTextSelection({ from: 1 + "Ship ".length, to: 1 + "Ship it".length });
  });

  const toolbar =
    box.container.querySelector<HTMLElement>('[role="toolbar"][aria-label="Formatting"]') ??
    assert.fail("the toolbar stands over the words");

  const presses = [...toolbar.querySelectorAll("button")].map((each) =>
    each.getAttribute("aria-label"),
  );

  assert.deepEqual(presses, ["Bold", "Italic", "Strikethrough", "Code", "Link"]);

  act(() => toolbar.querySelector<HTMLButtonElement>('button[aria-label="Bold"]')?.click());
  pressInComposer(box.container, "Enter");
  await settle();

  assert.deepEqual(
    box.sent.map((each) => each.text),
    ["Ship **it** now"],
  );
});

/** The agent as the service answers a message it took. */
const TAKEN: AgentAgentAnswer = {
  agent: {
    id: "agent-1",
    taskId: "plan-1",
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: null,
    createdAt: 1_800_000_000_000,
    status: AGENT_STATUS.RUNNING,
    turnId: null,
  },
};

/** The box mounted, its one send answered only as the test lets it. */
async function answeredLater() {
  let answer: (answered: AgentAgentAnswer) => void = ignore;

  const box = await mounted(
    () =>
      new Promise<AgentAgentAnswer>((resolve) => {
        answer = resolve;
      }),
  );

  return { ...box, answer: (answered: AgentAgentAnswer) => answer(answered) };
}

/** The box mounted, each send answered only as the test lets it, in the order they went. */
async function answeredInTurn() {
  const answers: ((answered: AgentAgentAnswer) => void)[] = [];

  const box = await mounted(
    () =>
      new Promise<AgentAgentAnswer>((resolve) => {
        answers.push(resolve);
      }),
  );

  return {
    ...box,
    answer: async (index: number, answered: AgentAgentAnswer) => {
      answers[index]?.(answered);
      await settle();
    },
  };
}

test("a message sent with Send hands the caret to the box as it opens again", async () => {
  const box = await answeredLater();
  typeInComposer(box.container, "Fix the bug");
  const send = box.button("Send");
  assert.ok(send);
  send.focus();
  act(() => send.click());
  await settle();

  box.answer(TAKEN);
  await settle();
  assert.equal(document.activeElement === composerEditor(box.container), true);
});

test("a box that opens again after a send leaves the caret where the developer went meanwhile", async () => {
  const box = await answeredLater();
  typeInComposer(box.container, "Fix the bug");
  pressInComposer(box.container, "Enter");
  await settle();
  const elsewhere = document.createElement("input");
  document.body.append(elsewhere);
  elsewhere.focus();

  box.answer(TAKEN);
  await settle();
  assert.equal(document.activeElement === elsewhere, true);
});

test("a box that opens again after a send leaves the caret on a press of its own foot the developer went to meanwhile", async () => {
  const box = await answeredLater();
  typeInComposer(box.container, "Fix the bug");
  pressInComposer(box.container, "Enter");
  await settle();

  const plus = box.container.querySelector<HTMLButtonElement>(
    'button[aria-label="Add files and more"]',
  );

  assert.ok(plus);
  plus.focus();

  box.answer(TAKEN);
  await settle();
  assert.equal(document.activeElement === plus, true);
});

test("an Enter an input method is composing sends nothing, and Shift+Enter is a new line", async () => {
  const box = await mounted();
  typeInComposer(box.container, "日本");
  pressInComposer(box.container, "Enter", { isComposing: true, keyCode: 229 });
  pressInComposer(box.container, "Enter", { shiftKey: true });
  await settle();
  assert.deepEqual(box.sent, []);
});

test("on a coarse pointer Enter is a new line in the box, and Send sends the lines", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)",
    addEventListener: ignore,
    removeEventListener: ignore,
  }));
  const box = await mounted();
  typeInComposer(box.container, "Fix the bug");
  pressInComposer(box.container, "Enter");
  typeInComposer(box.container, "then ship it");
  await settle();
  assert.equal(box.sent.length, 0, "Enter sent nothing");

  const send = box.button("Send");
  assert.ok(send);
  act(() => send.click());
  await settle();
  assert.deepEqual(
    box.sent.map((each) => each.text),
    ["Fix the bug\nthen ship it"],
  );
});

test("the box leaves the caret where the developer is typing elsewhere, and Escape gives the caret up", async () => {
  const elsewhere = document.createElement("input");
  document.body.append(elsewhere);
  elsewhere.focus();
  const box = await mounted();
  assert.equal(document.activeElement, elsewhere);

  composerEditor(box.container).focus();
  pressInComposer(box.container, "Escape");
  assert.notEqual(document.activeElement, composerEditor(box.container));
});

test("a / opens the repository's skills over the caret, the keys move through them, and a pick writes its chip", async () => {
  const box = await mounted();
  typeInComposer(box.container, "Ship it with /");
  await settle();

  const rows = () =>
    [...box.container.querySelectorAll('[role="listbox"] [role="option"]')].map((row) => ({
      name: row.querySelector(".ui-combobox-option-label")?.textContent,
      chosen: row.getAttribute("aria-selected"),
    }));

  assert.deepEqual(rows(), [
    { name: "/release", chosen: "true" },
    { name: "/deploy", chosen: "false" },
  ]);
  const editor = composerEditor(box.container);
  assert.equal(editor.getAttribute("aria-expanded"), "true");
  assert.equal(
    editor.getAttribute("aria-activedescendant"),
    box.container.querySelector('[role="option"]')?.id,
  );

  pressInComposer(box.container, "ArrowDown");
  pressInComposer(box.container, "Enter");
  await settle();
  assert.equal(box.sent.length, 0, "the Enter picked rather than sent");
  assert.equal(box.container.querySelector('[role="listbox"]'), null);
  assert.equal(
    box.container.querySelector(".agent-composer-input [data-skill-ref] .ui-inline-ref-label")
      ?.textContent,
    "/deploy",
  );
  typeInComposer(box.container, "now");
  pressInComposer(box.container, "Enter");
  await settle();
  assert.deepEqual(
    box.sent.map((each) => each.text),
    ["Ship it with /deploy now"],
  );
});

test("a / opening the message lists the box's commands ahead of the skills, a skill named as one left out, and a command typed as the first word runs rather than sending, the box held until a /clear is answered, but /compact, which goes as a message", async () => {
  // The Goals experiment offers /goal.
  writeAppState(stateWith({ [EXPERIMENT.GOALS]: true }, {}));
  let cleared = 0;
  let answerClear: (took: boolean) => void = ignore;

  const box = await mounted(undefined, {
    model: MODEL,
    skills: () =>
      Promise.resolve({
        skills: [
          ...SKILLS,
          {
            name: "compact",
            description: "Use to squash commits.",
            source: TASK_SKILL_SOURCE.REPOSITORY,
            path: ".agents/skills/compact/SKILL.md",
          },
        ],
      }),
    onClear: () => {
      cleared += 1;

      return new Promise((resolve) => {
        answerClear = resolve;
      });
    },
  });

  const names = () =>
    [...box.container.querySelectorAll('[role="listbox"] [role="option"]')].map(
      (row) => row.querySelector(".ui-combobox-option-label")?.textContent,
    );

  typeInComposer(box.container, "/");
  await settle();
  assert.deepEqual(names(), ["/model", "/compact", "/clear", "/goal", "/release", "/deploy"]);
  typeInComposer(box.container, "new");
  await settle();
  // An alias finds its command.
  assert.deepEqual(names(), ["/clear"]);

  pressInComposer(box.container, "Escape");
  pressInComposer(box.container, "Enter");
  await settle();
  assert.equal(cleared, 1);
  assert.equal(box.shown(), "");
  // Note that the box takes no message until the new session stands, so none reaches the old one.
  assert.equal(composerEditor(box.container).getAttribute("aria-disabled"), "true");
  answerClear(true);
  await settle();
  assert.equal(composerEditor(box.container).getAttribute("aria-disabled"), null);

  // A /model with words after it opens the menu as a bare one does, its words dropped rather than sent.
  typeInComposer(box.container, "/model sonnet");
  pressInComposer(box.container, "Enter");
  await settle();
  assert.equal(box.shown(), "");
  assert.equal(box.sent.length, 0);

  typeInComposer(box.container, "/compact keep the plan");
  pressInComposer(box.container, "Enter");
  await settle();
  assert.deepEqual(
    box.sent.map((each) => each.text),
    ["/compact keep the plan"],
  );
  assert.equal(cleared, 1);
});

test("a box with a model chip and no session, as New task's, lists /model alone where there are no skills, and runs it, chosen or typed, by opening the model menu", async () => {
  const box = await mounted(undefined, {
    model: MODEL,
    skills: () => Promise.resolve({ skills: [] }),
  });

  const rows = () =>
    [...box.container.querySelectorAll('[role="listbox"] [role="option"]')].map(
      (row) => row.querySelector(".ui-combobox-option-label")?.textContent,
    );

  const menuOpen = () =>
    box.container.querySelector(".agent-model-chip button")?.getAttribute("aria-expanded");

  typeInComposer(box.container, "/");
  await settle();
  assert.deepEqual(rows(), ["/model"]);

  pressInComposer(box.container, "Enter");
  await settle();
  assert.equal(menuOpen(), "true");
  assert.equal(box.shown(), "");
  pressInComposer(box.container, "Escape");
  await settle();

  // A session's commands run nowhere here, so a /clear typed goes as the words it is.
  typeInComposer(box.container, "/clear");
  await settle();
  assert.deepEqual(rows(), []);
  pressInComposer(box.container, "Escape");
  pressInComposer(box.container, "Enter");
  await settle();
  assert.deepEqual(
    box.sent.map((each) => each.text),
    ["/clear"],
  );
});

test("a skill named as a command the box does not run, as /compact in New task's, is still offered under its name", async () => {
  const box = await mounted(undefined, {
    model: MODEL,
    skills: () =>
      Promise.resolve({
        skills: [
          {
            name: "compact",
            description: "Use to squash commits.",
            source: TASK_SKILL_SOURCE.REPOSITORY,
            path: ".agents/skills/compact/SKILL.md",
          },
        ],
      }),
  });

  typeInComposer(box.container, "/compact");
  await settle();

  const rows = [...box.container.querySelectorAll('[role="listbox"] [role="option"]')].map(
    (row) => row.querySelector(".ui-combobox-option-detail")?.textContent,
  );

  assert.deepEqual(rows, ["Use to squash commits."]);
});

test("a box starting an agent, with no session yet, lists /goal beside /model but no command that needs a session", async () => {
  // The Goals experiment offers /goal.
  writeAppState(stateWith({ [EXPERIMENT.GOALS]: true }, {}));

  const box = await mounted(undefined, {
    model: MODEL,
    startsGoal: true,
    skills: () => Promise.resolve({ skills: [] }),
  });

  const names = () =>
    [...box.container.querySelectorAll('[role="listbox"] [role="option"]')].map(
      (row) => row.querySelector(".ui-combobox-option-label")?.textContent,
    );

  typeInComposer(box.container, "/");
  await settle();
  assert.deepEqual(names(), ["/model", "/goal"]);
});

test("a box whose model runs on Cursor, which keeps no goal, lists no /goal", async () => {
  // The Goals experiment offers /goal.
  writeAppState(stateWith({ [EXPERIMENT.GOALS]: true }, {}));

  const box = await mounted(undefined, {
    model: { ...MODEL, choice: { model: "cursor/composer-2.5", effort: "default" } },
    startsGoal: true,
    skills: () => Promise.resolve({ skills: [] }),
  });

  const names = () =>
    [...box.container.querySelectorAll('[role="listbox"] [role="option"]')].map(
      (row) => row.querySelector(".ui-combobox-option-label")?.textContent,
    );

  typeInComposer(box.container, "/");
  await settle();
  assert.deepEqual(names(), ["/model"]);
});

test("a row of the skills' list leads with a book, says what it is for and where it comes from, and hangs the skill's card beside it", async () => {
  const box = await mounted();
  typeInComposer(box.container, "Ship it with /");
  await settle();
  const [row] = box.container.querySelectorAll('[role="listbox"] [role="option"]');
  assert.ok(row, "the list offers the skills");
  assert.equal(
    row.querySelector(".ui-combobox-option-detail")?.textContent,
    SKILLS[0]?.description,
  );
  assert.equal(row.querySelector(".ui-combobox-option-hint")?.textContent, "Repository");

  restOn(row);

  const card = document.querySelector<HTMLElement>(".ui-tooltip-card > [data-skill-card]");
  assert.equal(card?.querySelector(".ui-hover-card-name")?.textContent, "/release");
  assert.equal(card?.querySelector(".ui-hover-card-note")?.textContent, SKILLS[0]?.description);
});

test("Escape closes the skills' list without leaving the box, and the list stays closed while the word is typed on", async () => {
  const box = await mounted();
  typeInComposer(box.container, "/re");
  await settle();
  assert.ok(box.container.querySelector('[role="listbox"]'));

  pressInComposer(box.container, "Escape");
  assert.equal(box.container.querySelector('[role="listbox"]'), null);
  assert.equal(document.activeElement, composerEditor(box.container));
  typeInComposer(box.container, "l");
  assert.equal(box.container.querySelector('[role="listbox"]'), null);
});

/** A microphone that opens at once and a recorder that hands over what it heard as it stops, in place of the Mac's. */
function stubMicrophone(): void {
  const track = { stop: ignore };
  const stream = { getTracks: () => [track] };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: () => Promise.resolve(stream),
      enumerateDevices: () => Promise.resolve([]),
    },
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      createAnalyser() {
        return { fftSize: 0, frequencyBinCount: 0, getByteTimeDomainData: ignore };
      }
      createMediaStreamSource() {
        return { connect: ignore };
      }
      resume() {
        return Promise.resolve();
      }
      close() {
        return Promise.resolve();
      }
    },
  );
  vi.stubGlobal(
    "MediaRecorder",
    class {
      state = "inactive";
      ondataavailable: ((event: { data: Blob }) => void) | undefined;
      onstop: (() => void) | undefined;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["clip"]) });
        this.onstop?.();
      }
    },
  );
}

test("a dictation's words land where the caret stood as it began, spaced from the words around them", async () => {
  stubMicrophone();
  // The strip draws still under reduced motion, which jsdom has no answer to.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
    addEventListener: ignore,
    removeEventListener: ignore,
  }));
  fakeAppBridge({});
  // Main answers the microphone granted, and no route to prefer.
  fakeActPort({
    [ACT_KIND.MICROPHONE_REQUEST]: () => Promise.resolve(MICROPHONE_STATUS.GRANTED),
    [ACT_KIND.MICROPHONE_ROUTE]: () => Promise.resolve(undefined),
    [ACT_KIND.DICTATION_TRANSCRIBE]: () => Promise.resolve({ text: "the bug in" }),
  });
  const box = await mounted();
  typeInComposer(box.container, "Fix this later");
  const editor = composerEditor(box.container).editor;
  assert.ok(editor, "the editor is running");
  // The caret goes after "Fix", as a press there would put it.
  act(() => editor.commands.setTextSelection(4));

  const dictate = box.button("Dictate");
  assert.ok(dictate, "the microphone is offered");
  act(() => dictate.click());
  await settle();
  typeInComposer(box.container, "typed");
  pressInComposer(box.container, "Enter");
  await settle();

  assert.equal(box.shown(), "Fix the bug in this later");
  assert.deepEqual(box.sent, [], "the Enter finished the dictation rather than sending");
  typeInComposer(box.container, " again");
  assert.equal(box.shown(), "Fix the bug in again this later", "the caret stands after the words");
});

test("a dictation the service refused for want of an OpenAI key says to add one in Settings, not that the recording failed", async () => {
  stubMicrophone();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
    addEventListener: ignore,
    removeEventListener: ignore,
  }));
  fakeAppBridge({});
  fakeActPort({
    [ACT_KIND.MICROPHONE_REQUEST]: () => Promise.resolve(MICROPHONE_STATUS.GRANTED),
    [ACT_KIND.MICROPHONE_ROUTE]: () => Promise.resolve(undefined),
    [ACT_KIND.DICTATION_TRANSCRIBE]: () =>
      Promise.resolve({ failure: AGENT_CALL_FAILURE.OPENAI_KEY_MISSING }),
  });
  const box = await mounted();
  const dictate = box.button("Dictate");
  assert.ok(dictate, "the microphone is offered");
  act(() => dictate.click());
  await settle();
  pressInComposer(box.container, "Enter");
  await settle();

  const said = box.container.textContent ?? "";
  assert.match(said, /Add an OpenAI API key in Settings/u);
  assert.doesNotMatch(said, /could not be transcribed/u);
  assert.equal(box.shown(), "", "nothing was put in the box");
});

/** The box at an agent's tab's foot with the microphone stubbed, every clip read as `transcribed` answers. */
async function mountedForDictation(transcribed: () => Promise<{ text: string }>) {
  stubMicrophone();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
    addEventListener: ignore,
    removeEventListener: ignore,
  }));
  fakeAppBridge({});
  fakeActPort({
    [ACT_KIND.MICROPHONE_REQUEST]: () => Promise.resolve(MICROPHONE_STATUS.GRANTED),
    [ACT_KIND.MICROPHONE_ROUTE]: () => Promise.resolve(undefined),
    [ACT_KIND.DICTATION_TRANSCRIBE]: transcribed,
  });
  const sender: MessageSender = () => new Promise(ignore);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(withQueryClient(createElement(Box, { sender }))));
  await settle();

  const press = (label: string) => {
    const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    assert.ok(found, `${label} is offered`);
    act(() => found.click());
  };

  return { container, press };
}

test('a clip sent for reading draws its ring and its "Transcribing" together, the word with no dots, before the settle delay has passed', async () => {
  const box = await mountedForDictation(() => new Promise(ignore));
  box.press("Dictate");
  await settle();
  box.press("Done");
  await settle();

  const reading = box.container.querySelector(".dictation-transcribing");
  assert.ok(reading, "the strip says it is transcribing");
  assert.ok(reading.querySelector('[data-slot="spinner"]'), "the ring stands with the word");
  assert.equal(reading.querySelector(":scope > [aria-hidden]")?.textContent, "Transcribing");
});

/** The box under the window's repository doors, its one message refused for a repository its owner's other workspace reaches, and every later one taken. */
async function mountedRefusedForMove() {
  const sent: { text: string; clientKey: string }[] = [];
  const moves: { resolve: (moved: boolean) => void }[] = [];

  const sender: MessageSender = (_agentId, { text, clientKey }) => {
    sent.push({ text, clientKey });

    return Promise.resolve(
      sent.length === 1
        ? {
            failure: AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE,
            unreached: {
              reason: REPOSITORY_UNREACHED.OTHER_WORKSPACE,
              repository: "Acme/Relay",
              workspace: { id: "team-1", name: "Acme Team" },
            },
          }
        : { failure: AGENT_CALL_FAILURE.UNANSWERED },
    );
  };

  const doors: RepositoryRemedyDoors = {
    openWorkspaceGitHub: ignore,
    openGitHub: ignore,
    chooseRepository: ignore,
    openBilling: () => undefined,
    moveTask: () => new Promise<boolean>((resolve) => moves.push({ resolve })),
  };

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(
      withQueryClient(
        createElement(RepositoryRemedyProvider, { value: doors }, createElement(Box, { sender })),
      ),
    ),
  );
  await settle();
  typeInComposer(container, "Rebase on main");
  pressInComposer(container, "Enter");
  await settle();

  const move =
    [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Move task to Acme Team",
    ) ?? assert.fail("the note offers the move");

  act(() => move.click());
  await settle();

  return {
    container,
    sent,
    landMove: async () => {
      act(() => moves[0]?.resolve(true));
      await settle();
    },
  };
}

test("a message refused for a repository its owner's other workspace reaches moves the plan, then sends the same words again under the same key", async () => {
  const box = await mountedRefusedForMove();
  assert.equal(composerEditor(box.container).textContent, "", "the words stay on their line");

  await box.landMove();

  assert.deepEqual(
    box.sent.map((each) => each.text),
    ["Rebase on main", "Rebase on main"],
  );
  assert.equal(box.sent[1]?.clientKey, box.sent[0]?.clientKey);
});

/** What a remedy's press opened: pages of GitHub's, and places in Settings. */
interface OpenedByRemedy {
  readonly github: string[];
  readonly settings: SettingsLink[];
}

/** The box under the window's doors and Settings opener, its one message refused for `unreached`; answers what each press opened. */
async function mountedRefusedOnToken(unreached: RepositoryUnreached) {
  const opened: OpenedByRemedy = { github: [], settings: [] };

  const sender: MessageSender = () =>
    Promise.resolve({ failure: AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE, unreached });

  const doors: RepositoryRemedyDoors = {
    openWorkspaceGitHub: ignore,
    openGitHub: (url) => opened.github.push(url),
    chooseRepository: ignore,
    openBilling: () => undefined,
    moveTask: () => Promise.resolve(false),
  };

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(
      withQueryClient(
        createElement(
          OpenSettingsProvider,
          { value: (link: SettingsLink) => opened.settings.push(link) },
          createElement(RepositoryRemedyProvider, { value: doors }, createElement(Box, { sender })),
        ),
      ),
    ),
  );
  await settle();
  typeInComposer(container, "Rebase on main");
  pressInComposer(container, "Enter");
  await settle();

  const press = (label: string) =>
    act(() =>
      (
        [...container.querySelectorAll("button")].find((each) => each.textContent === label) ??
        assert.fail(`the note offers ${label}`)
      ).click(),
    );

  return { container, opened, press };
}

test("a message refused because GitHub refused the member's own token offers Update GitHub token, which opens Settings › Profile", async () => {
  const box = await mountedRefusedOnToken({
    reason: REPOSITORY_UNREACHED.TOKEN_INVALID,
    repository: "acme/relay",
  });

  box.press("Update GitHub token");

  assert.ok(box.container.textContent?.includes("Your GitHub token was refused."));
  assert.deepEqual(box.opened.settings, [{ page: SETTINGS_VIEW.ACCOUNT }]);
  assert.deepEqual(box.opened.github, []);
});

test("a message refused because the member's token is not authorized for the organization's SAML SSO offers to authorize it, which opens GitHub's page", async () => {
  const authorizeUrl = "https://github.com/orgs/acme/sso?authorization_request=fixture";

  const box = await mountedRefusedOnToken({
    reason: REPOSITORY_UNREACHED.TOKEN_SSO,
    repository: "acme/relay",
    authorizeUrl,
  });

  box.press("Authorize token for acme");

  assert.deepEqual(box.opened.github, [authorizeUrl]);
  assert.deepEqual(box.opened.settings, []);
});

test("a message refused for want of a connected credential is reported as the service's refusal, by its word, and opens no issue", async () => {
  const reported: Parameters<ShownFailureSentry["logger"]["warn"]>[] = [];
  let issues = 0;

  const recording: ShownFailureSentry = {
    captureException: () => {
      issues += 1;

      return "";
    },
    logger: {
      warn: (_message, attributes) => reported.push(["warn", attributes]),
      error: (_message, attributes) => reported.push(["error", attributes]),
    },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({
      getPropagationContext: () => ({ traceId: "0af7651916cd43dd8448eb211c80319c" }),
    }),
  };

  const uninstall = installShownFailureReporter(
    (report) => sendShownFailure(recording, report),
    testQueryClientNow(),
  );

  try {
    const box = await mounted(() =>
      Promise.resolve({
        failure: AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING,
        provider: MODEL_PROVIDER.ANTHROPIC,
      }),
    );

    typeInComposer(box.container, "Rebase on main");
    pressInComposer(box.container, "Enter");
    await settle();
  } finally {
    uninstall();
  }

  assert.deepEqual(
    reported.map(([level, attributes]) => [
      level,
      attributes["failure.surface"],
      attributes["failure.kind"],
      attributes["failure.code"],
    ]),
    [["warn", "agent.send", "refused", AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING]],
  );
  assert.equal(issues, 0);
});

test("a message the host never heard comes back into the box, since nothing drew it", async () => {
  const box = await mounted(() => Promise.reject(new Error("the act port closed")));
  typeInComposer(box.container, "Fix the bug");
  pressInComposer(box.container, "Enter");
  await settle();

  assert.equal(box.shown(), "Fix the bug");
});

test("every message refused as the agent ends for good is kept for Continue, in the order sent", async () => {
  const box = await answeredInTurn();
  typeInComposer(box.container, "Fix tests");
  pressInComposer(box.container, "Enter");
  await settle();
  typeInComposer(box.container, "Update docs");
  pressInComposer(box.container, "Enter");
  await settle();

  await box.answer(0, { failure: AGENT_CALL_FAILURE.AGENT_RETIRED });
  await box.answer(1, { failure: AGENT_CALL_FAILURE.AGENT_RETIRED });
  assert.equal(box.container.querySelector("output")?.dataset.unsent, "Fix tests\n\nUpdate docs");
});

test("a message refused because the agent's host was removed closes the box on those words, with no Retry", async () => {
  const box = await answeredInTurn();
  typeInComposer(box.container, "Fix tests");
  pressInComposer(box.container, "Enter");
  await settle();

  await box.answer(0, { failure: AGENT_CALL_FAILURE.DEVICE_REMOVED });

  assert.ok(
    box.container.textContent?.includes(
      "This machine was removed. Start a new agent in the cloud or add it again.",
    ),
    "the host's removal is named",
  );
  assert.ok(
    ![...box.container.querySelectorAll("button")].some((each) => each.textContent === "Retry"),
    "no Retry, since no retry reaches a removed host",
  );
});

test("while the agent's turn is starting, its status not yet running, a box that queues on Enter offers Queue in Send's place", async () => {
  /** The box while a turn starts: the tab says it works, as a line the box sent still on its way does, while the agent's status still reads the turn before. */
  function Starting(): ReactNode {
    const composer = useAgentComposer({
      sending: useOutbox("agent-1"),
      unsend: unsendOutbox,
      agentId: "agent-1",
      taskId: "plan-1",
      messages: [],
      send: outboxed(() => new Promise(ignore)),
    });

    return createElement(AgentComposer, {
      ...QUIET_COMPOSER,
      composer,
      queueing: {
        working: true,
        enterQueues: true,
        onQueue: ignore,
        editing: false,
        onSave: ignore,
        onSteer: ignore,
        onCancel: ignore,
      },
    });
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(withQueryClient(createElement(Starting))));
  await settle();

  typeInComposer(container, "Then open the pull request.");
  await settle();

  assert.ok(container.querySelector('button[aria-label="Queue"]'), "Send reads Queue");
});

test("while the agent's turn runs, a touch held on Send sends the other way: a box whose Enter steers queues", async () => {
  const done: string[] = [];

  /** The box while a turn runs, Enter steering, each way a message leaves recorded. */
  function Running(): ReactNode {
    const composer = useAgentComposer({
      sending: useOutbox("agent-1"),
      unsend: unsendOutbox,
      agentId: "agent-1",
      taskId: "plan-1",
      messages: [],
      send: outboxed((_agentId, { text }) => {
        done.push(`sent ${text}`);

        return new Promise(ignore);
      }),
    });

    return createElement(AgentComposer, {
      ...QUIET_COMPOSER,
      composer,
      queueing: {
        working: true,
        enterQueues: false,
        onQueue: () => done.push("queued"),
        editing: false,
        onSave: ignore,
        onSteer: ignore,
        onCancel: ignore,
      },
    });
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(withQueryClient(createElement(Running))));
  await settle();
  typeInComposer(container, "Then open the pull request.");
  await settle();

  const send =
    container.querySelector<HTMLButtonElement>('button[aria-label="Send"]') ??
    assert.fail("Send is drawn");

  vi.useFakeTimers();

  try {
    act(() => {
      send.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", isPrimary: true }),
      );
    });
    act(() => vi.advanceTimersByTime(1000));
    act(() => {
      send.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" }));
    });
  } finally {
    vi.useRealTimers();
  }

  assert.deepEqual(done, ["queued"]);
});

test("Talk stands beside Dictate only in a box that calls its agent", async () => {
  const tab = await mounted(undefined, { talksIn: "plan-1" });
  const other = await mounted();
  assert.ok(tab.button("Dictate"));
  assert.ok(tab.button("Talk"), "an agent's tab's box offers a call");
  assert.equal(other.button("Talk")?.ariaLabel, undefined, "a box that calls no agent offers none");
});
