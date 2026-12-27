// @vitest-environment jsdom

import { Store } from "@tanstack/react-store";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import type { NewAgentTalk } from "./agent-talk.js";
import { DraftAgentTab } from "./draft-agent-tab.js";

test("a new agent's draft holds Call while it has unsent words, which a call would drop", async () => {
  const talkDoor = new Store<NewAgentTalk | undefined>(undefined);
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = async (prompt: string) => {
    act(() =>
      root.render(
        withQueryClient(
          createElement(DraftAgentTab, {
            draft: { id: "draft", prompt, attachments: [], choice: undefined },
            control: agentsControl(),
            workspaceId: undefined,
            talkDoor,
          }),
        ),
      ),
    );
    await settleQueries();

    return talkDoor.state?.held;
  };

  expect(await draw("")).toBe(false);
  expect(await draw("Fix the invite email")).toBe(true);

  act(() => root.unmount());
});
