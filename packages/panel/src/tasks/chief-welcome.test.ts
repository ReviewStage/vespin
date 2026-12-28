// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { type ChiefStart, ChiefStartCard } from "./chief-welcome.js";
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
        createElement(ChiefStartCard, { agentId: "chief", taskId: null, start }),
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

test("the setup checklist opens on making Managers and the cloud environment, ahead of the connections and the first task", () => {
  const words = askWords(SHELL_ROOM.WIDE, {
    ...START,
    shown: CHIEF_START_SHOWN.CHECKLIST,
    managersLeft: true,
    environmentLeft: true,
  });

  const places = [
    CHIEF_START.MANAGERS,
    CHIEF_START.ENVIRONMENT,
    CHIEF_START.AGENT,
    CHIEF_START.GITHUB,
    CHIEF_START.FIRST_TASK,
  ].map((title) => words.indexOf(title));

  expect(places).not.toContain(-1);
  expect(places).toEqual(places.toSorted((one, other) => one - other));
});
