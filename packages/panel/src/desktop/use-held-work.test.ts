// @vitest-environment jsdom

import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { useHeldWork } from "./use-held-work.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function listed(id: string, status: ListedAgent["status"]): ListedAgent {
  return {
    id,
    title: id,
    taskId: null,
    workspaceId: "workspace-1",
    repository: null,
    model: "claude-opus-5-5",
    effort: "high",
    createdAt: 1,
    status,
    turnId: null,
  };
}

function Sidebar({ agents }: { agents: readonly ListedAgent[] }): React.JSX.Element {
  const { working, onPointerEnter, onPointerLeave } = useHeldWork(agents);

  return createElement(
    "aside",
    { onPointerEnter, onPointerLeave },
    agents
      .filter(working)
      .map(({ id }) => id)
      .join(" "),
  );
}

test("an agent that settles or arrives under the pointer keeps its section until the pointer leaves the sidebar", () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  onTestFinished(() => act(() => root.unmount()));

  const draw = (...agents: ListedAgent[]) =>
    act(() => root.render(createElement(Sidebar, { agents })));

  const shown = () => document.querySelector("aside")?.textContent;

  const cross = (type: "pointerover" | "pointerout") =>
    act(() => {
      document
        .querySelector("aside")
        ?.dispatchEvent(
          new PointerEvent(type, { bubbles: true, relatedTarget: document.documentElement }),
        );
    });

  draw(listed("one", AGENT_STATUS.RUNNING));
  cross("pointerover");
  draw(listed("one", AGENT_STATUS.COMPLETED), listed("two", AGENT_STATUS.RUNNING));
  expect(shown()).toBe("one two");
  draw(listed("one", AGENT_STATUS.COMPLETED), listed("two", AGENT_STATUS.COMPLETED));
  expect(shown()).toBe("one two");

  cross("pointerout");
  expect(shown()).toBe("");
});
