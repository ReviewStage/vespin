// @vitest-environment jsdom

import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { TASKS_READ, type TasksRead } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { MemberDirectory } from "../member-directory.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { handState, stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { type ChiefStart, ChiefStartCard, useChiefStart } from "./chief-welcome.js";
import { CHIEF_START, CHIEF_START_SHOWN, chiefAsks } from "./chief-welcome-model.js";

const REPOSITORIES = ["ada/relay", "ada/ledger"];

const START: ChiefStart = {
  shown: CHIEF_START_SHOWN.ASKS,
  reading: false,
  managersLeft: false,
  environmentLeft: false,
  manages: true,
  unpaid: undefined,
  models: [],
  mend: undefined,
  repositoryLeft: false,
  repositories: REPOSITORIES,
};

afterEach(() => {
  document.body.innerHTML = "";
});

function askWords(room: ShellRoom, start: ChiefStart = START): string {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      createElement(
        ShellRoomContext.Provider,
        { value: room },
        createElement(ChiefStartCard, {
          agentId: "chief",
          taskId: null,
          start,
          hire: { hiring: false, hired: [], ready: true, hire: () => undefined },
          hiring: false,
          hired: [],
          suggest: () => undefined,
        }),
      ),
    ),
  );
  const words = document.body.textContent ?? "";
  act(() => root.unmount());

  return words;
}

test("on a phone the Chief of Staff's asks show their whole title and drop the description, while a wide room keeps both", () => {
  const asks = chiefAsks(REPOSITORIES);
  const phone = askWords(SHELL_ROOM.NARROW);
  const wide = askWords(SHELL_ROOM.WIDE);

  for (const ask of asks) {
    expect(phone).toContain(ask.words);
    expect(phone).not.toContain(ask.what);
    expect(wide).toContain(ask.words);
    expect(wide).toContain(ask.what);
  }
});

test("the setup checklist puts the connections first, then making managers and the cloud environment that need them, then the first task", () => {
  const words = askWords(SHELL_ROOM.WIDE, {
    ...START,
    shown: CHIEF_START_SHOWN.CHECKLIST,
    managersLeft: true,
    environmentLeft: true,
  });

  const places = [
    CHIEF_START.AGENT,
    CHIEF_START.GITHUB,
    CHIEF_START.MANAGERS,
    CHIEF_START.ENVIRONMENT,
    CHIEF_START.FIRST_TASK,
  ].map((title) => words.indexOf(title));

  expect(places).not.toContain(-1);
  expect(places).toEqual(places.toSorted((one, other) => one - other));
});

const TEAM: Workspace = {
  id: "workspace-relay",
  name: "Relay",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

async function startRead(workspaces: Workspace[], status: TasksRead): Promise<ChiefStart> {
  const tasks = { ...stateWith({}, {}).tasks, workspaces, workspacesStatus: status };
  handState({}, { tasks });
  let start: ChiefStart | undefined;

  function Reader(): null {
    start = useChiefStart(
      { model: "", machine: AGENT_MACHINE.DEVICE },
      [],
      false,
      false,
      false,
      true,
    );

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      withQueryClient(
        createElement(MemberDirectory, {
          workspace: { id: TEAM.id },
          readerId: "ada",
          children: createElement(Reader),
        }),
      ),
    ),
  );
  act(() => root.unmount());

  if (start === undefined) throw new Error("The start was not read");

  return start;
}

test("the environment step waits for the member's role, and is never a plain member's to do", async () => {
  const unread = await startRead([], TASKS_READ.READING);
  expect(unread.reading).toBe(true);
  expect(unread.manages).toBeUndefined();

  const member = await startRead([TEAM], TASKS_READ.READY);
  expect(member.manages).toBe(false);
  expect(member.environmentLeft).toBe(false);
});
