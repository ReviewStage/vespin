// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { AGENT_BRIEF, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import type { Failure } from "@repo/features/failure-remedy";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActKind, PortActPayload } from "@repo/host/contract";
import { taskListFollowing } from "@repo/host/task-list-following";
import { holdFrames, settleFrames } from "@repo/ui/testing/frames";
import type { WireBoundaryInput } from "@repo/wire";
import { act, createElement, Fragment, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { useDraftsOwner } from "../composer-drafts.js";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import { type FakeActPort, fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { listedAgent } from "../testing/tasks-control.js";
import { ToastHost } from "../toast.js";
import { type AgentsControl, type ModelsRead, useAgents, useTaskAgents } from "./use-agents.js";

const TASK = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const AGENT = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

const STARTED: AgentSummary = {
  id: AGENT,
  taskId: TASK,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: null,
  createdAt: 1,
  status: AGENT_STATUS.STARTING,
  turnId: null,
};

interface Standing {
  taskId: string | undefined;
  repository: string | null;
  /** The agents the task list carries, on any task; none where it does not carry the open task. */
  listedAgents?: readonly AgentSummary[];
}

/** The task list as it stands for a test: the open task and the agents it carries, or neither where it carries none. */
function standingView({ taskId, repository, listedAgents }: Standing): ListedTasksView {
  const carried = taskId !== undefined && listedAgents !== undefined;

  return {
    ...IDLE_TASKS_VIEW,
    listStatus: TASKS_READ.READY,
    tasks: carried
      ? [
          {
            id: taskId,
            workspaceId: "workspace",
            name: "Task",
            createdAt: 1,
            updatedAt: 1,
            repository,
          },
        ]
      : [],
    taskAgents: (listedAgents ?? []).map((agent) => listedAgent(agent)),
  };
}

/** Any kind the hook asks. */
type AnyKind = PortActKind;

/** One act as the hook asked it. */
interface Asked {
  kind: AnyKind;
  payload: unknown;
}

/** The kinds the hook sends on mutations or reads through Query rather than its `act`. */
const SENT_ON_MUTATIONS: readonly AnyKind[] = [
  ACT_KIND.AGENTS_START,
  ACT_KIND.AGENTS_STOP,
  ACT_KIND.AGENTS_REWIND,
  ACT_KIND.AGENTS_CLEAR,
  ACT_KIND.AGENTS_MESSAGE,
  ACT_KIND.AGENTS_CHOOSE,
  ACT_KIND.AGENTS_SERVERS,
  ACT_KIND.AGENTS_RENAME,
  ACT_KIND.AGENTS_ARCHIVE,
  ACT_KIND.AGENTS_DELETE,
  ACT_KIND.AGENTS_INBOX_ANSWER,
  ACT_KIND.AGENTS_INBOX_MESSAGE,
  ACT_KIND.AGENTS_INBOX_START,
  // The reads asked through fetchQuery reach the act port too.
  ACT_KIND.TASKS_SKILLS,
  ACT_KIND.AGENTS_PAGE,
  ACT_KIND.AGENTS_MESSAGES,
  ACT_KIND.AGENTS_INBOX_ATTACHMENT,
];

const roots: Root[] = [];

beforeEach(() => holdFrames());

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await settleFrames();
}

/** No one signed in to the window, whose drafts it reads, as the window's root holds them. */
function NoOneSignedIn(): null {
  useDraftsOwner(undefined);

  return null;
}

/**
 * Mounts the hook over a service the test scripts act by act: each kind
 * answers from its own queue of answers, and every ask is written down. The
 * window's toast and its drafts owner stand beside it, so an unmount closes
 * the window, files and all.
 */
function mount(initial: Standing, keyPrefix = "key") {
  const asked: Asked[] = [];
  const started: string[] = [];

  /** An answer as a test queues it: at once, or a promise it settles when it chooses. */
  type Queued = WireBoundaryInput | Promise<WireBoundaryInput>;

  const answers = new Map<AnyKind, Queued[]>();
  let keys = 0;
  let control: AgentsControl | undefined;
  let modelsRead: ModelsRead | undefined;
  let restand: ((next: Standing) => void) | undefined;

  /** One ask answered from its kind's queue, and written down. */
  const scripted = <Payload>(kind: AnyKind, payload: Payload): Promise<WireBoundaryInput> => {
    asked.push({ kind, payload });
    const next = answers.get(kind)?.shift();

    if (next === undefined) return Promise.reject(new Error("Not answered in this test."));

    return Promise.resolve(next);
  };

  // Note that the writes the hook sends on its mutations reach the act port, which answers them from the same script.
  fakeActPort({
    ...fakeActPortCalls(),
    // SAFETY: the test scripts each kind's answer in that kind's own shape.
    ...(Object.fromEntries(
      SENT_ON_MUTATIONS.map((kind) => [
        kind,
        <Payload>(payload: Payload) => scripted(kind, payload),
      ]),
    ) as Partial<FakeActPort>),
  });

  // The task list's collections, fed as the window's follow feeds them, a version a standing.
  const following = taskListFollowing();
  let version = 0;

  const lay = (standing: Standing) => {
    version += 1;
    following.write(version, standingView(standing));
  };

  lay(initial);

  function Probe() {
    const [held, setHeld] = useState(initial);
    restand = setHeld;

    const agents = useAgents({
      taskId: held.taskId,
      repository: held.repository,
      agentsFollowed: true,
      onOpenIntegrations: () => undefined,
      onOpenApiKeys: () => undefined,
      onStarted: (agentId) => started.push(agentId),
      mintKey: () => {
        keys += 1;

        return `${keyPrefix}-${keys}`;
      },
    });

    control = useTaskAgents(agents.control);
    modelsRead = agents.modelsRead;

    return null;
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  return {
    asked,
    started,
    /** Queues the answers one kind gives, in order. */
    answer: (kind: AnyKind, ...queued: Queued[]) => {
      answers.set(kind, [...(answers.get(kind) ?? []), ...queued]);
    },
    mount: async () => {
      const surface = createElement(
        Fragment,
        null,
        createElement(NoOneSignedIn),
        createElement(TaskListCollectionsProvider, {
          collections: following.collections,
          children: createElement(Probe),
        }),
        createElement(ToastHost),
      );

      act(() => root.render(withQueryClient(surface)));
      await settle();
    },
    control: () => {
      assert.ok(control);

      return control;
    },
    /** Where the newest read of the models stands, as the hook hands it beside the control. */
    modelsRead: () => {
      assert.ok(modelsRead);

      return modelsRead;
    },
    stand: async (next: Partial<Standing>) => {
      act(() => {
        lay({ ...initial, ...next });
        restand?.({ ...initial, ...next });
      });
      await settle();
    },
  };
}

/** The Starts the hook asked, each with the payload its kind takes. */
function startPayloads(
  asked: readonly Asked[],
): readonly PortActPayload<typeof ACT_KIND.AGENTS_START>[] {
  const starts = asked.filter((each) => each.kind === ACT_KIND.AGENTS_START);

  // SAFETY: an ask recorded under the Start kind carries the payload the hook built for that kind.
  return starts.map((each) => each.payload as PortActPayload<typeof ACT_KIND.AGENTS_START>);
}

test("a draft asks nothing of the service, one per plan, until its first message starts the agent on those words as its prompt under the draft's key, with the MCP servers it switched off, opening its tab", async () => {
  const OTHER_TASK = "3c2d1e0f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
  const tab = mount({ taskId: TASK, repository: "acme/relay", listedAgents: [] });
  tab.answer(
    ACT_KIND.AGENTS_START,
    { failure: AGENT_CALL_FAILURE.UNANSWERED },
    { agent: { ...STARTED, brief: AGENT_BRIEF.PROMPT } },
  );
  await tab.mount();

  let draft = "";
  act(() => {
    draft = tab.control().onNewDraft();
  });
  assert.equal(tab.control().draft?.id, draft);
  let again = "";
  act(() => {
    again = tab.control().onNewDraft();
  });
  assert.equal(again, draft, "the plan's one draft is answered again");
  assert.deepEqual(startPayloads(tab.asked), [], "a draft starts nothing");

  // The words, the choice, and the servers off are the draft's, held while another task opens a draft of its own.
  const prompt = "Rename the invite email's subject.";
  const choice = { model: "openai/gpt-6.1-sol", effort: "xhigh" };
  const disabledServers = [INTEGRATION_PROVIDER.LINEAR];
  act(() => tab.control().onDraftHeld((now) => ({ ...now, text: prompt })));
  act(() => tab.control().onDraftChange({ choice }));
  act(() => tab.control().onDraftChange({ disabledServers }));
  await tab.stand({ taskId: OTHER_TASK });
  assert.equal(tab.control().draft, undefined);
  let other = "";
  act(() => {
    other = tab.control().onNewDraft();
  });
  assert.notEqual(other, draft);
  await tab.stand({ taskId: TASK });
  assert.deepEqual(tab.control().draft, {
    id: draft,
    prompt,
    attachments: [],
    choice,
    disabledServers,
  });

  let failed: Failure | undefined;
  await act(async () => {
    // Every server switched back on is still sent, so the account's choice for new agents does not stand in for it.
    failed = await tab.control().startPrompt(draft, prompt, choice, [], []);
  });
  assert.equal(failed?.text, "The agent could not be started.");
  assert.equal(tab.control().draft?.id, draft, "a send that did not start keeps the draft");
  assert.deepEqual(tab.started, []);

  // The files attached to the words are the draft's too, and go with the prompt.
  const notes = { name: "notes.md", mediaType: "text/plain", data: "IyBOb3Rlcw==" } as const;
  act(() =>
    tab.control().onDraftHeld((now) => ({ ...now, attachments: [...now.attachments, notes] })),
  );
  assert.deepEqual(tab.control().draft?.attachments, [notes]);
  await act(async () => {
    failed = await tab.control().startPrompt(draft, prompt, undefined, [notes], disabledServers);
  });
  assert.equal(failed, undefined);
  assert.deepEqual(startPayloads(tab.asked), [
    { taskId: TASK, idempotencyKey: draft, prompt, disabledServers: [], ...choice },
    {
      taskId: TASK,
      idempotencyKey: draft,
      prompt,
      attachments: [notes],
      disabledServers,
    },
  ]);
  assert.deepEqual(tab.started, [AGENT]);
  assert.equal(tab.control().draft, undefined, "the started draft is let go");
  await tab.stand({ taskId: OTHER_TASK });
  assert.equal(tab.control().draft?.id, other, "another plan's draft stands");
});

test("a plan's Start stands its agent's tab at once under the press's key, which gives way to the agent the list carries once made, or to nothing where it was refused", async () => {
  const tab = mount({ taskId: TASK, repository: "acme/relay", listedAgents: [] });
  let land: (answer: WireBoundaryInput) => void = () => undefined;
  tab.answer(
    ACT_KIND.AGENTS_START,
    new Promise<WireBoundaryInput>((resolve) => {
      land = resolve;
    }),
    { failure: AGENT_CALL_FAILURE.INVALID_CHOICE },
  );
  await tab.mount();

  act(() => {
    void tab.control().start.onPress({ model: "openai/gpt-6.1-sol", effort: "xhigh" });
  });
  await settle();
  assert.deepEqual(tab.control().start.pending, { key: "key-1", model: "openai/gpt-6.1-sol" });
  assert.deepEqual(tab.control().agentIds, ["key-1"]);
  assert.deepEqual(tab.started, ["key-1"], "its tab is chosen on the press");

  // The host answers the Start once the list carries its agent.
  await tab.stand({ listedAgents: [STARTED] });
  await act(async () => land({ agent: STARTED }));
  await settle();
  assert.equal(tab.control().start.pending, undefined);
  assert.deepEqual(tab.control().agentIds, [AGENT]);
  assert.deepEqual(tab.started, ["key-1", AGENT]);

  let refused: Failure | undefined;
  await act(async () => {
    refused = await tab.control().start.onPress();
  });
  assert.equal(tab.control().start.pending, undefined);
  assert.deepEqual(tab.control().agentIds, [AGENT], "a refused Start leaves no tab");
  assert.equal(
    refused?.text,
    "That model isn't offered any more. Choose another.",
    "and answers why",
  );
});

test("continuing an agent starts on the task from its whole transcript under the agent's own key, a press asked again after no answer carrying the same key, and the new agent's tab opens as a Start's does", async () => {
  const SOURCE = "9d2b7b5a-4e3f-4e9c-9c77-7a5d8b3f4c32";
  const continued = { ...STARTED, from: { agentId: SOURCE, steps: 3, totalSteps: 3 } };
  const tab = mount({ taskId: TASK, repository: "acme/relay", listedAgents: [] });
  tab.answer(
    ACT_KIND.AGENTS_START,
    { failure: AGENT_CALL_FAILURE.UNANSWERED },
    { agent: continued },
  );
  await tab.mount();
  const continueAgent = tab.control().continueAgent ?? assert.fail("a Start could run");

  let failed: Failure | undefined;
  await act(async () => {
    failed = await continueAgent(SOURCE);
  });
  assert.equal(failed?.text, "The agent could not be started.");
  assert.deepEqual(tab.started, []);
  // The host answers the Start once the list carries the agent it made.
  await tab.stand({ listedAgents: [continued] });
  await act(async () => {
    failed = await continueAgent(SOURCE);
  });
  await settle();

  assert.equal(failed, undefined);
  assert.deepEqual(startPayloads(tab.asked), [
    { taskId: TASK, idempotencyKey: "key-1", from: { agentId: SOURCE } },
    { taskId: TASK, idempotencyKey: "key-1", from: { agentId: SOURCE } },
  ]);
  assert.deepEqual(tab.started, [AGENT]);
  assert.deepEqual(
    tab.control().agents?.map((agent) => agent.from?.agentId),
    [SOURCE],
    "the new agent joins the list, naming what it continues",
  );
});
