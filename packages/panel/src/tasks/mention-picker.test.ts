// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement, useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, onTestFinished, test } from "vitest";
import type { MentionNode } from "../description-editor/contract.js";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import {
  MENTION_MENU_SIDE,
  type MentionableAgent,
  type MentionPicker,
  type MentionSource,
  useMentionPicker,
} from "./mention-picker.js";
import { mentionableAgent } from "./task-mentions.js";

const TASK_ID = "5d1c8e2a-4b7f-4a9e-8c3d-2f6a1b0e9d7c";

const AT_TYPED = { start: 0, query: "", rect: { left: 0, top: 0, bottom: 0 } };

const RELEASE_MANAGER: AgentSummary = {
  id: "3c1f6a2e-8b4d-4f7a-9e2c-5d6b7a8c9e0f",
  taskId: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

const TASK_AGENT: AgentSummary = {
  id: "8e4a2c6f-1d3b-4f5a-9c7e-0b2d4f6a8c1e",
  taskId: TASK_ID,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Build teammate invitations",
  createdAt: 1,
  status: AGENT_STATUS.RUNNING,
  turnId: null,
};

let root: Root | undefined;
let picker: MentionPicker | undefined;
let quiet: (() => void) | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  picker = undefined;
  quiet?.();
  quiet = undefined;
});

function OpenPicker({
  source,
  onChoose,
}: {
  source: MentionSource;
  onChoose: (mention: MentionNode) => void;
}): React.ReactNode {
  const room = useRef<HTMLElement | null>(null);

  picker = useMentionPicker({
    source,
    room,
    side: MENTION_MENU_SIDE.BELOW,
    onChoose,
    onRetype: () => undefined,
  });

  const { onTrigger } = picker;

  useEffect(() => onTrigger(AT_TYPED), [onTrigger]);

  return picker.menu;
}

test.each([
  ["its title", null, true, "Release manager"],
  ["its personal name alone", "Alex", true, "Alex"],
  ["its title while personal names are off", "Alex", false, "Release manager"],
])(
  "Enter on a bare @ picks the first Manager by %s once the workspace's agents arrive",
  async (_, personalName, on, name) => {
    onTestFinished(
      installFlagClient(fixtureFlagClient(on ? [FEATURE_FLAG.MANAGER_PERSONAL_NAME] : [])),
    );
    quiet = fakeAppPlatform(QUIET_PANEL);
    const agentsRead = Promise.withResolvers<readonly MentionableAgent[]>();
    const chosen: MentionNode[] = [];

    const source: MentionSource = {
      holder: { taskId: TASK_ID },
      taskName: "Teammate invitations",
      workspace: "stage",
      repository: null,
      text: () => "",
      agents: [mentionableAgent(TASK_AGENT, new Map(), undefined)],
      readAgents: () => agentsRead.promise,
    };

    const host = document.createElement("div");
    root = createRoot(host);
    await act(async () => {
      root?.render(
        withQueryClient(
          createElement(OpenPicker, { source, onChoose: (mention) => chosen.push(mention) }),
        ),
      );
    });
    await settleQueries();

    await act(async () =>
      agentsRead.resolve([
        mentionableAgent({ ...RELEASE_MANAGER, personalName }, new Map(), undefined),
      ]),
    );
    await settleQueries();

    const label = [...host.querySelectorAll(".ui-combobox-option-label")].find(
      (each) => each.textContent === name,
    );

    expect(label).toBeDefined();
    expect(label?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();

    act(() => {
      picker?.onKey(new KeyboardEvent("keydown", { key: "Enter" }));
    });

    expect(chosen.map((mention) => mention.name)).toEqual([name]);
  },
);
