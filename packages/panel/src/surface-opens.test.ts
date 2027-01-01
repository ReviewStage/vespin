// @vitest-environment jsdom

import assert from "node:assert/strict";
import { SURFACE_KIND, SURFACE_PLATFORM, SURFACE_SOURCE } from "@repo/features/surface-open";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { localTab } from "@repo/ui/tab-strip-model";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { fixtureAdminRead } from "./admin/admin-fixture.js";
import { runAppCommand } from "./app-commands.js";
import { TerminalsHeld } from "./tasks/terminal-held.js";
import { TERMINAL_STATE, TERMINAL_UNREACHED } from "./tasks/terminal-model.js";
import { TerminalSession, TerminalSessions } from "./tasks/terminal-session.js";
import { TerminalTab } from "./tasks/terminal-tab.js";
import { TerminalsContext } from "./tasks/use-terminal-session.js";
import type { TerminalModule } from "./terminal/contract.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { handState } from "./testing/app-state.js";
import { drawAppWindow, letAppWindowGo, settleWindow } from "./testing/app-window.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "./testing/copy-feedback.js";
import { openedSpans, recordedSpans } from "./testing/recorded-spans.js";
import { installScrollIntoView } from "./testing/scroll-into-view.js";
import { landedBundles, onSideBundles } from "./testing/side-bundles.js";
import { agentsControl } from "./testing/tasks-control.js";

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const TASKS = { ...IDLE_TASKS_VIEW, listStatus: TASKS_READ.READY, workspaces: [ACME] };

const AGENT_ID = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

beforeEach(() => {
  installScrollIntoView();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});

afterEach(() => {
  letAppWindowGo();
  testQueryClientNow().clear();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function opensOf(recorded: ReturnType<typeof recordedSpans>, kind: string) {
  return openedSpans(recorded).filter((each) => each.kind === kind);
}

function recordedInWindow() {
  const recorded = recordedSpans(SURFACE_PLATFORM.DESKTOP);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(performance.now()));

    return 0;
  });

  return recorded;
}

test("each settings page opened times its own open, and says nothing of which page it was", async () => {
  const recorded = recordedInWindow();
  handState({}, { tasks: TASKS });
  const visit = await drawAppWindow();

  await visit(`/${ACME.slug}/settings/shortcuts`);
  await visit(`/${ACME.slug}/settings/preferences`);

  const open = {
    kind: SURFACE_KIND.SETTINGS,
    source: SURFACE_SOURCE.LOCAL,
    switched: true,
    rows: 1,
  };

  assert.deepEqual(opensOf(recorded, SURFACE_KIND.SETTINGS), [open, open]);
  assert.doesNotMatch(
    JSON.stringify(recorded.map((span) => span.attributes())),
    /shortcuts|preferences|acme/iu,
  );
});

test("an admin page times its open from its read's answer, and a page read before from the one it holds", async () => {
  const recorded = recordedInWindow();
  fakeActPort({ [ACT_KIND.ADMIN_READ]: (params) => Promise.resolve(fixtureAdminRead(params)) });
  handState({}, { tasks: TASKS, access: { admin: true } });
  const visit = await drawAppWindow();

  await visit(`/${ACME.slug}/admin`);
  await vi.waitFor(() => expect(opensOf(recorded, SURFACE_KIND.ADMIN)).toHaveLength(1));
  await visit(`/${ACME.slug}/settings`);
  await visit(`/${ACME.slug}/admin`);
  await vi.waitFor(() => expect(opensOf(recorded, SURFACE_KIND.ADMIN)).toHaveLength(2));

  const open = { kind: SURFACE_KIND.ADMIN, switched: true, rows: 1 };
  assert.deepEqual(opensOf(recorded, SURFACE_KIND.ADMIN), [
    { ...open, source: SURFACE_SOURCE.NETWORK },
    { ...open, source: SURFACE_SOURCE.MIXED },
  ]);
});

test("the command palette times each open from the key that opened it, with the rows it lists", async () => {
  const recorded = recordedInWindow();
  handState({}, { tasks: TASKS });
  await drawAppWindow();
  const key = new KeyboardEvent("keydown", { key: "k", bubbles: true });
  const pressedAt = performance.now() - 200;
  vi.spyOn(key, "timeStamp", "get").mockReturnValue(pressedAt);

  act(() => {
    document.body.dispatchEvent(key);
    runAppCommand(APP_COMMAND.COMMAND_PALETTE);
  });
  await settleWindow();

  const rows = document.querySelectorAll('[role="option"]').length;
  expect(rows).toBeGreaterThan(0);
  assert.deepEqual(opensOf(recorded, SURFACE_KIND.COMMAND_PALETTE), [
    { kind: SURFACE_KIND.COMMAND_PALETTE, source: SURFACE_SOURCE.LOCAL, switched: true, rows },
  ]);

  const [span] = recorded.filter((each) => each.endedAt - each.startedAt >= 200);
  assert.ok(span, "the open starts at the key");
});

const SCREEN: TerminalModule = {
  create: () => ({
    write: () => undefined,
    attach: () => undefined,
    detach: () => undefined,
    dim: () => undefined,
    focus: () => undefined,
    find: {
      find: () => undefined,
      clear: () => undefined,
      onTally: () => () => undefined,
      selection: () => "",
    },
    dispose: () => undefined,
  }),
};

async function drawnTerminal() {
  handState({}, { tasks: TASKS });

  const bundles = await Effect.runPromise(
    landedBundles({ terminal: () => Promise.resolve(SCREEN) }),
  );

  const tab = localTab(AGENT_ID, "shell-1", "Local 1");

  const session = new TerminalSession(
    {
      agentId: AGENT_ID,
      attach: () => new Promise(() => undefined),
      stateOf: () => undefined,
      ended: () => undefined,
    },
    "terminal-1",
  );

  const held = new TerminalsHeld();
  const sessions = new TerminalSessions();
  vi.spyOn(sessions, "session").mockReturnValue(session);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  onTestFinished(() => act(() => root.unmount()));

  const show = async (shown: boolean) => {
    act(() =>
      root.render(
        withQueryClient(
          onSideBundles(
            bundles,
            createElement(
              TerminalsContext,
              { value: { held, sessions } },
              createElement(TerminalTab, {
                tab,
                agents: agentsControl(),
                shown,
                onOpenAgent: () => undefined,
                onClose: () => undefined,
              }),
            ),
          ),
        ),
      ),
    );
    await settleQueries();
  };

  return { session, show };
}

test("a terminal tab times its open once its shell attaches, and each switch back to it", async () => {
  const recorded = recordedSpans(SURFACE_PLATFORM.DESKTOP);
  const { session, show } = await drawnTerminal();

  await show(true);
  assert.deepEqual(openedSpans(recorded), [], "a shell still connecting has not opened");
  act(() => session.states.setState(() => ({ kind: TERMINAL_STATE.ATTACHED })));
  await show(false);
  await show(true);

  const open = {
    kind: SURFACE_KIND.TERMINAL,
    source: SURFACE_SOURCE.LOCAL,
    switched: true,
    rows: 1,
  };

  assert.deepEqual(openedSpans(recorded), [open, open]);
});

test("a terminal tab whose shell cannot be reached times no open, even once it attaches", async () => {
  const recorded = recordedSpans(SURFACE_PLATFORM.DESKTOP);
  const { session, show } = await drawnTerminal();

  await show(true);
  act(() =>
    session.states.setState(() => ({
      kind: TERMINAL_STATE.UNREACHABLE,
      why: TERMINAL_UNREACHED.SHELL,
    })),
  );
  act(() => session.states.setState(() => ({ kind: TERMINAL_STATE.ATTACHED })));

  assert.deepEqual(openedSpans(recorded), []);
});
