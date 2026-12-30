// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { LINK_DESTINATION, type ReadLink } from "@repo/features/link-grammar";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { DESCRIPTION_ACTOR, type DescriptionLastEdit, type Task } from "@repo/features/task-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { PanelHostData } from "../host-data.js";
import { testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl, listedAgent, taskAgentsOf } from "../testing/tasks-control.js";
import { DescriptionBody } from "./description-body.js";
import {
  type EditAgents,
  EditedBy,
  type EditPlace,
  editAgentsOf,
  useEditAgents,
} from "./edit-ref.js";
import type { HeldAgents } from "./use-agents.js";
import { OpenLinkProvider } from "./use-open-link.js";

function agentOn(
  taskId: string | null,
  id: string,
  title: string,
  extra: Partial<AgentSummary> = {},
): AgentSummary {
  return {
    id,
    taskId,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title,
    createdAt: 1,
    status: AGENT_STATUS.RUNNING,
    turnId: null,
    ...extra,
  };
}

const INVITES_WRITER = agentOn("task-invites", "agent-invites", "Invite writer");

const SEATS_WRITER = agentOn("task-seats", "agent-seats", "Seat counter");

const BUG_FIXER_MANAGER = agentOn(null, "agent-manager", "Bug Fixer", {
  kind: AGENT_KIND.MANAGER,
  face: { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.BLUE },
  status: AGENT_STATUS.COMPLETED,
});

const REPORT_WRITER = agentOn("task-other", "agent-report", "Report writer", {
  status: AGENT_STATUS.COMPLETED,
});

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function EditAgentsOf({
  control,
  drawn,
}: {
  control: HeldAgents;
  drawn: (EditAgents | undefined)[];
}): null {
  drawn.push(useEditAgents(control, undefined));

  return null;
}

function followingWith(agents: readonly AgentSummary[]) {
  const following = taskListFollowing();

  following.write(1, {
    tasks: [],
    taskAgents: agents.map((agent) => listedAgent(agent)),
  });

  return following;
}

test("an edit's agents door handed out for one task names that task's agents as they last stood once another task is open", () => {
  root = createRoot(document.createElement("div"));
  const drawn: (EditAgents | undefined)[] = [];
  const renamed = { ...INVITES_WRITER, title: "Invite sender" };

  const invites = (writer: AgentSummary) =>
    taskAgentsOf(agentsControl({ agents: [writer] }), "task-invites");

  const seats = taskAgentsOf(agentsControl({ agents: [SEATS_WRITER] }), "task-seats");

  act(() => root?.render(createElement(EditAgentsOf, { control: invites(INVITES_WRITER), drawn })));
  const opened = drawn.at(-1);
  act(() => root?.render(createElement(EditAgentsOf, { control: invites(renamed), drawn })));
  act(() => root?.render(createElement(EditAgentsOf, { control: seats, drawn })));

  expect(opened?.agentNow(INVITES_WRITER.id)).toBe(renamed);
});

test("EditedBy resolves a cross-task agent and a Manager from workspace agents with their real name, icon/face, and open action", () => {
  const container = document.createElement("div");
  root = createRoot(container);
  const opened: ReadLink[] = [];
  const following = followingWith([INVITES_WRITER, REPORT_WRITER, BUG_FIXER_MANAGER]);

  const place: EditPlace = {
    reader: { readerId: "user-1", members: [] },
    sections: [],
    agents: editAgentsOf(
      taskAgentsOf(agentsControl({ agents: [INVITES_WRITER] }), "task-invites"),
      undefined,
    ),
  };

  const reportEdit: DescriptionLastEdit = {
    actor: DESCRIPTION_ACTOR.AGENT,
    agentId: REPORT_WRITER.id,
    at: 100,
    duringCall: false,
  };

  const managerEdit: DescriptionLastEdit = {
    actor: DESCRIPTION_ACTOR.AGENT,
    agentId: BUG_FIXER_MANAGER.id,
    at: 200,
    duringCall: false,
  };

  act(() =>
    root?.render(
      withQueryClient(
        createElement(PanelHostData, {
          client: testQueryClientNow(),
          taskList: following.collections,
          children: createElement(
            OpenLinkProvider,
            { value: (link: ReadLink) => opened.push(link) },
            createElement(
              "div",
              null,
              createElement(EditedBy, { edit: reportEdit, place }),
              createElement(EditedBy, { edit: managerEdit, place }),
            ),
          ),
        }),
      ),
    ),
  );

  const refs = container.querySelectorAll<HTMLElement>("[data-actor-ref]");
  expect(refs).toHaveLength(2);

  expect(refs[0]?.textContent).toContain("Report writer");
  expect(refs[1]?.textContent).toContain("Bug Fixer");
  expect(refs[1]?.querySelector(".ui-manager-face")).not.toBeNull();

  act(() => {
    refs[0]?.click();
    refs[1]?.click();
  });

  expect(opened.map((link) => link.place)).toEqual([
    { kind: LINK_DESTINATION.AGENT, taskId: "task-other", agentId: REPORT_WRITER.id },
    { kind: LINK_DESTINATION.AGENT, agentId: BUG_FIXER_MANAGER.id },
  ]);
});

test("ChangedLine renders visible editor chips for cross-task agents and Managers instead of an ActorStack", () => {
  const container = document.createElement("div");
  root = createRoot(container);
  const following = followingWith([INVITES_WRITER, REPORT_WRITER, BUG_FIXER_MANAGER]);

  const task: Task = {
    id: "task-invites",
    workspaceId: "workspace-listed",
    name: "Invite teammates",
    createdAt: 1,
    updatedAt: 300,
    repository: null,
    description: {
      body: "## Context\nOne\n\n## Goal\nTwo\n\n## Plan\nThree\n",
      assumptions: [],
    },
    sectionEdits: [
      {
        section: "Context",
        actor: DESCRIPTION_ACTOR.AGENT,
        agentId: BUG_FIXER_MANAGER.id,
        at: 100,
        duringCall: false,
      },
      {
        section: "Goal",
        actor: DESCRIPTION_ACTOR.AGENT,
        agentId: BUG_FIXER_MANAGER.id,
        at: 200,
        duringCall: false,
      },
      {
        section: "Plan",
        actor: DESCRIPTION_ACTOR.AGENT,
        agentId: REPORT_WRITER.id,
        at: 300,
        duringCall: false,
      },
    ],
  };

  const agents = editAgentsOf(
    taskAgentsOf(agentsControl({ agents: [INVITES_WRITER] }), "task-invites"),
    undefined,
  );

  act(() =>
    root?.render(
      withQueryClient(
        createElement(PanelHostData, {
          client: testQueryClientNow(),
          taskList: following.collections,
          children: createElement(DescriptionBody, {
            task,
            agents,
            looks: {
              changed: new Set(["Context", "Goal", "Plan"]),
              dismiss: () => undefined,
            },
          }),
        }),
      ),
    ),
  );

  const note = container.querySelector(".description-changed-note");
  expect(note).not.toBeNull();
  expect(note?.querySelector(".actor-stack")).toBeNull();

  const chips = note?.querySelectorAll<HTMLElement>("[data-actor-ref]");
  expect(chips).toHaveLength(2);
  expect(chips?.[0]?.textContent).toContain("Bug Fixer");
  expect(chips?.[0]?.querySelector(".ui-manager-face")).not.toBeNull();
  expect(chips?.[1]?.textContent).toContain("Report writer");
  expect(note?.textContent).toContain("3 sections by Bug Fixer and Report writer");
});
