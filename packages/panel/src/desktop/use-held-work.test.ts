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

function listed(
  id: string,
  status: ListedAgent["status"],
  taskId: string | null = null,
): ListedAgent {
  return {
    id,
    title: id,
    taskId,
    workspaceId: "workspace-1",
    repository: null,
    model: "claude-opus-5-5",
    effort: "high",
    createdAt: 1,
    status,
    turnId: null,
  };
}

const NO_ASKS: ReadonlySet<string> = new Set();

function Sidebar({
  agents,
  asks,
}: {
  agents: readonly ListedAgent[];
  asks: ReadonlySet<string>;
}): React.JSX.Element {
  const { workOf, onPointerEnter, onPointerLeave } = useHeldWork(agents, asks);

  return createElement(
    "aside",
    { onPointerEnter, onPointerLeave },
    agents
      .filter((agent) => workOf(agent).working && !workOf(agent).asking)
      .map(({ id }) => id)
      .join(" "),
  );
}

test("an agent that settles, asks, or joins a task under the pointer moves no row until the pointer leaves the sidebar", () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  onTestFinished(() => act(() => root.unmount()));

  const draw = (agents: ListedAgent[], asks = NO_ASKS) =>
    act(() => root.render(createElement(Sidebar, { agents, asks })));

  const shown = () => document.querySelector("aside")?.textContent;

  const cross = (type: "pointerover" | "pointerout") =>
    act(() => {
      document
        .querySelector("aside")
        ?.dispatchEvent(
          new PointerEvent(type, { bubbles: true, relatedTarget: document.documentElement }),
        );
    });

  const resting = listed("resting", AGENT_STATUS.COMPLETED, "task");
  const joined = listed("joined", AGENT_STATUS.RUNNING, "task");

  draw([listed("one", AGENT_STATUS.RUNNING), resting]);
  cross("pointerover");
  draw([listed("one", AGENT_STATUS.RUNNING), resting, joined]);
  expect(shown()).toBe("one");
  draw([listed("one", AGENT_STATUS.COMPLETED), listed("two", AGENT_STATUS.RUNNING)]);
  expect(shown()).toBe("one two");
  draw(
    [listed("one", AGENT_STATUS.COMPLETED), listed("two", AGENT_STATUS.RUNNING)],
    new Set(["two"]),
  );
  expect(shown()).toBe("one two");

  const fresh = listed("fresh", AGENT_STATUS.COMPLETED, "new task");
  draw([listed("one", AGENT_STATUS.COMPLETED), fresh]);
  draw([
    listed("one", AGENT_STATUS.COMPLETED),
    fresh,
    listed("late", AGENT_STATUS.RUNNING, "new task"),
  ]);
  expect(shown()).toBe("one");

  draw([listed("one", AGENT_STATUS.COMPLETED), resting, joined]);
  expect(shown()).toBe("one");

  cross("pointerout");
  expect(shown()).toBe("joined");
});
