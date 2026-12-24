// @vitest-environment jsdom

import { CHIEF_START_SHOWN, chiefAsks } from "@repo/features/chief-welcome";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { type ChiefStart, ChiefStartCard } from "./chief-welcome.js";

const REPOSITORIES = ["ada/relay", "ada/ledger"];

const START: ChiefStart = {
  shown: CHIEF_START_SHOWN.ASKS,
  written: false,
  unpaid: undefined,
  models: [],
  mend: undefined,
  repositoryLeft: false,
  repositories: REPOSITORIES,
};

afterEach(() => {
  document.body.innerHTML = "";
});

function askWords(room: ShellRoom): string {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      createElement(
        ShellRoomContext.Provider,
        { value: room },
        createElement(ChiefStartCard, {
          agentId: "chief",
          taskId: null,
          start: START,
          indented: true,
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
