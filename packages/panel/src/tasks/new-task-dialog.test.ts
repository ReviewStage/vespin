// @vitest-environment jsdom

import assert from "node:assert/strict";
import { CHAPTERS_MODEL_DEFAULT } from "@repo/features/chapters-model-choice";
import { FAILURE_REASON, type Failure } from "@repo/features/failure-remedy";
import { type CatalogModel, MODEL_PROVIDER, type ModelChoice } from "@repo/features/models-wire";
import type { SettingsLink } from "@repo/settings/settings-views";
import { Effect, Predicate } from "effect";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { OpenSettingsProvider } from "../open-settings.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handHostReads, holdRepositoryLists, type RepositoriesRead } from "../testing/app-state.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import { withQueryClient, writeHandedAppState } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { NO_REPOSITORIES, tasksControl, withNewTaskShown } from "../testing/tasks-control.js";
import { NewTaskDialog } from "./new-task-dialog.js";
import type { RepositoryChooser } from "./repository-chip.js";
import type { NewTaskAgent, NewTaskPreset, NewTaskStart } from "./use-new-task.js";

/**
 * New task as the developer meets it: a card over the window whose head row
 * holds the repository chip, over the composer, whose words start a coding agent. Each test
 * stands the dialog in an owner that opens it and puts it away as the tab
 * does, so closing is read as the card leaving the window.
 */

const roots: Root[] = [];

/** The models the composer's chip offers: Opus, and its fast version. */
const MODELS: readonly CatalogModel[] = [
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
  },
  {
    id: "anthropic/claude-opus-5.5-fast",
    name: "Claude Opus 5.5 (Fast)",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
  },
];

/** The models the chip offers in this test, `MODELS` unless it says otherwise. */
let models: readonly CatalogModel[] = MODELS;

/** The account's default model, as the host holds it for the composer's chip. */
const DEFAULT_CHOICE: ModelChoice = { model: "anthropic/claude-opus-5.5", effort: "high" };

// Landed before any card renders, as the panel lands it after its first paint.
beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  models = MODELS;
  installScrollIntoView();
  installEditorLayout();
  fakeAppBridge({});
  // Note that a card nothing pays for draws the harnesses' marks, which read the platform's assets.
  fakeAppPlatform(QUIET_PANEL);
  // Note that the chip names the account's default as the host holds it.
  handHostReads({
    preferences: {
      rows: {
        agent: DEFAULT_CHOICE,
        chaptersModel: CHAPTERS_MODEL_DEFAULT,
        slackNotifications: true,
        sounds: { list: [], choices: { finish: undefined, ask: undefined } },
      },
    },
  });
  fakeActPort({});
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.body.innerHTML = "";
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
}

/**
 * The dialog open in its owner, a start answered by `answer` and each
 * start's name and repository written down, with the agent it asked for;
 * `preset` is what the press that opened it chose, a repository as a
 * repository group's + does; a start answered by a promise stays out until
 * the test settles it. An agent's start puts the card away as it is pressed
 * and a refusal opens it again on what it held, as the tab does.
 */
async function mount(
  answer: string | Failure | undefined | Promise<Failure | undefined> = undefined,
  preset?: NewTaskPreset,
  chooser: Partial<RepositoryChooser> & {
    /** What the service answers the chooser's workspace's repositories with, which the host holds for the chip. */
    readonly list?: () => Promise<RepositoriesRead>;
  } = {},
) {
  const { list, ...chose } = chooser;

  if (list !== undefined) holdRepositoryLists(handHostReads({}).deliverRepositoryLists, list);
  await writeHandedAppState();
  const starts: [string, string | null][] = [];
  const agents: (NewTaskAgent | undefined)[] = [];
  const startedIn: (string | undefined)[] = [];
  const control = tasksControl();

  let repositories: RepositoryChooser = {
    ...NO_REPOSITORIES,
    recent: ["acme/web", "acme/api"],
    ...chose,
  };

  const links: SettingsLink[] = [];
  let listed = control.newTask.workspaceId;
  let openAgain = (): void => undefined;

  function Owner() {
    const [open, setOpen] = useState(true);
    const [reopened, setReopened] = useState<NewTaskPreset | undefined>(undefined);
    openAgain = () => setOpen(true);

    const dialog = createElement(NewTaskDialog, {
      newTask: {
        ...control.newTask,
        workspaceId: listed,
        repositoriesIn: () => repositories,
        models,
        start: (
          name: string,
          repository: string | null,
          workspaceId: string | undefined,
          from?: NewTaskStart,
        ) => {
          starts.push([name, repository]);
          agents.push(from?.handed);
          startedIn.push(workspaceId);

          const refused = Promise.resolve(answer).then((said) =>
            Predicate.isString(said) ? { reason: FAILURE_REASON.OTHER, text: said } : said,
          );

          const card = from?.card;

          if (from?.handed === undefined || card === undefined) return refused;
          // An agent's start puts the card away as it is pressed, and a refusal opens it again on what it held, as the tab does.
          setOpen(false);

          return refused.then((note) => {
            if (note !== undefined) {
              setReopened({
                ...(card.purpose === undefined ? undefined : { purpose: card.purpose }),
                refused: { card, note },
              });
              setOpen(true);
            }

            return note;
          });
        },
        onClose: () => setOpen(false),
      },
    });

    return createElement(
      OpenSettingsProvider,
      { value: (link: SettingsLink) => links.push(link) },
      withNewTaskShown({ open, preset: reopened ?? preset }, dialog),
    );
  }

  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const container = document.createElement("div");
  document.body.append(container);
  let root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(Owner))));
  await settle();
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
  const field = (): HTMLElement => composerEditor(document);

  const button = (label: string) => {
    const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => each.getAttribute("aria-label") === label || each.textContent?.startsWith(label),
    );

    assert.ok(found, `${label} is drawn`);

    return found;
  };

  const press = async (key: string, on: HTMLElement, held: KeyboardEventInit = {}) => {
    act(() => {
      on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...held }));
    });
    await settle();
  };

  return {
    starts,
    /** The workspace each start asked for. */
    startedIn,
    /** The coding agent each start handed its words, where it asked for one. */
    agents,
    /** Every Settings link the dialog's presses followed. */
    links,
    opener,
    dialog,
    field,
    button,
    /** Words typed into the composer at its caret. */
    type: (words: string) => typeInComposer(document, words),
    /** A key pressed in the composer's field. */
    key: async (key: string, held: KeyboardEventInit = {}) => {
      pressInComposer(document, key, held);
      await settle();
    },
    press,
    /** Stands the dialog again over another chooser, as a workspace switch or the first workspaces read hands it. */
    rechoose: async (next: Partial<RepositoryChooser>) => {
      repositories = { ...repositories, ...next };
      act(() => root.render(withQueryClient(createElement(Owner))));
      await settle();
    },
    /** Stands the dialog again once the workspaces are read, listing `workspaceId`. */
    list: async (workspaceId: string | undefined) => {
      listed = workspaceId;
      act(() => root.render(withQueryClient(createElement(Owner))));
      await settle();
    },
    /** Opens New task again, as another press of it does. */
    reopen: async () => {
      act(() => openAgain());
      await settle();
    },
    /** Stands the window again from what it stored, as a relaunch does, the card open. */
    relaunch: async () => {
      act(() => {
        window.dispatchEvent(new Event("pagehide"));
      });
      act(() => root.unmount());
      root = createRoot(container);
      roots.push(root);
      act(() => root.render(withQueryClient(createElement(Owner))));
      await settle();
    },
    note: () => document.querySelector('[role="alert"]')?.textContent ?? undefined,
    /** What the composer asks for while its box is empty. */
    placeholder: () => document.querySelector(".agent-composer-placeholder")?.textContent,
    /** The round Start agent button, by its place at the foot's end; none while the box is empty, where Talk stands in its place. */
    startButton: () =>
      document.querySelector<HTMLButtonElement>('.ui-composer-foot button[type="submit"]'),
    /** The card's buttons in order, as a reader meets them. */
    controls: () =>
      [...(dialog()?.querySelectorAll("button") ?? [])].flatMap((each) =>
        getComputedStyle(each).display === "none"
          ? []
          : [each.getAttribute("aria-label") ?? each.textContent],
      ),
  };
}

test("Return starts the task without planning, Untitled, on the repository last used, and an agent on the words naming no model while the chip is unpicked", async () => {
  const card = await mount();
  assert.equal(card.startButton(), null, "an empty box holds Talk in Start's place");
  card.type("  Make the sidebar keep its folds.  ");
  await card.key("Enter");

  assert.deepEqual(card.starts, [["", "acme/web"]]);
  const [{ idempotencyKey, ...agent } = { idempotencyKey: "" }] = card.agents;
  assert.deepEqual(agent, {
    prompt: "Make the sidebar keep its folds.",
    attachments: [],
    choice: undefined,
  });
  assert.ok(idempotencyKey, "the agent's start carries the card's key");
});

test("words left in a card put away come back as New task opens again and after a relaunch, and a task started lets them go", async () => {
  const card = await mount();
  card.type("Dark mode");
  await card.key("Escape");
  assert.equal(card.dialog(), null, "one Escape puts away a card holding words");

  await card.reopen();
  assert.equal(card.field().textContent, "Dark mode");
  await card.relaunch();
  assert.equal(card.field().textContent, "Dark mode");

  await card.key("Enter");
  assert.equal(card.agents[0]?.prompt, "Dark mode");
  await card.reopen();
  assert.equal(card.field().textContent, "");
  await card.relaunch();
  assert.equal(card.field().textContent, "");
});

test("a refusal keeps the card and the words, says why under it, and Retry starts again", async () => {
  const card = await mount("Vespin cannot reach acme/web.");
  card.type("Dark mode toggle");
  await card.key("Enter");
  assert.ok(card.dialog());
  assert.match(card.note() ?? "", /Vespin cannot reach acme\/web\./u);
  assert.equal(card.field().textContent, "Dark mode toggle");
  act(() => card.button("Retry").click());
  await settle();
  assert.equal(card.starts.length, 2);
});

test("Retry after an agent's start that did not land carries the same key, and other words carry another", async () => {
  const card = await mount("The service did not answer.");
  card.type("Dark mode toggle");
  await card.key("Enter");
  act(() => card.button("Retry").click());
  await settle();
  card.type(" for the sidebar");
  await card.key("Enter");
  const keys = card.agents.map((agent) => agent?.idempotencyKey);

  assert.equal(keys.length, 3);
  assert.equal(keys[1], keys[0], "a press asking the same again is the same start");
  assert.notEqual(keys[2], keys[1], "other words are another start");
});
