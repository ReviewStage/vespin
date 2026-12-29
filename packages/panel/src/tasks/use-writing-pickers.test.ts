// @vitest-environment jsdom

import { CUSTOM_MCP_AUTH, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import type { MentionNode } from "../description-editor/contract.js";
import type { IntegrationStatuses } from "../integration-statuses.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState, signedInAs, stateWith } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { useHandedWords } from "./box-words.js";
import { MENTION_MENU_SIDE } from "./mention-picker.js";
import type { TaskMentionsValue } from "./task-mentions.js";
import { useWritingPickers, type WritingPickers } from "./use-writing-pickers.js";

const ADA = { id: "user-ada", email: "ada@example.com", name: "Ada" } as const;

const WORKSPACE = {
  id: "workspace-personal",
  slug: "ada",
  name: "Ada",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
} as const;

const TASK = {
  id: "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60",
  workspaceId: WORKSPACE.id,
  name: "Teammate invitations",
  number: 42,
  createdAt: 1,
  updatedAt: 1,
  repository: "ada/relay",
} as const;

const MENTIONS: TaskMentionsValue = {
  holder: undefined,
  taskName: "",
  workspace: WORKSPACE.slug,
  repository: "ada/relay",
  text: () => "",
  doors: {
    holder: undefined,
    place: { workspace: WORKSPACE.slug, repository: "ada/relay" },
    anchors: new Set(),
    onOpenTask: () => undefined,
    onOpenFile: undefined,
  },
};

const STATUSES: IntegrationStatuses = {
  workspaceId: WORKSPACE.id,
  loaded: true,
  statusOf: (server) =>
    server === "linear" ? INTEGRATION_STATUS.CONNECTED : INTEGRATION_STATUS.DISCONNECTED,
  accountsOf: () => [],
  canAdd: () => false,
  listed: () => true,
  signInOf: () => undefined,
  readFailed: false,
  readError: undefined,
  read: () => Promise.resolve(),
  signInBegun: () => undefined,
  cancelSignIn: () => Promise.resolve(false),
};

let root: Root | undefined;
let quiet: (() => void) | undefined;
let pickers: WritingPickers | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  pickers = undefined;
  quiet?.();
  quiet = undefined;
});

function Writing({
  mentions,
  onChoose,
}: {
  mentions: TaskMentionsValue | undefined;
  onChoose: (mention: MentionNode) => void;
}): null {
  const editor = useRef({
    chooseSkill: () => undefined,
    chooseSkillAtMention: () => undefined,
    chooseMention: onChoose,
    retypeMention: () => undefined,
  });

  pickers = useWritingPickers({
    editor,
    room: useRef<HTMLDivElement>(null),
    words: useHandedWords(""),
    side: MENTION_MENU_SIDE.BELOW,
    mentions,
    skills: undefined,
    servers: {
      statuses: STATUSES,
      workspaceId: WORKSPACE.id,
      place: { disabled: [], handed: undefined },
    },
  });

  return null;
}

async function writing(mentions: TaskMentionsValue | undefined): Promise<MentionNode[]> {
  quiet = fakeAppPlatform(QUIET_PANEL);
  const idle = stateWith({}, {});
  handState(
    {},
    {
      account: signedInAs(ADA).account,
      tasks: { ...idle.tasks, workspaces: [WORKSPACE], tasks: [TASK] },
      [LIVE_READ.CUSTOM_MCP_SERVERS]: {
        [WORKSPACE.id]: {
          rows: {
            servers: [
              {
                name: "wiki",
                url: "https://wiki.example.com/mcp",
                auth: CUSTOM_MCP_AUTH.NONE,
                status: CUSTOM_MCP_STATUS.CONNECTED,
                tools: 1,
                createdAt: 1,
              },
            ],
          },
        },
      },
    },
  );
  fakeActPort({});

  const chosen: MentionNode[] = [];
  root = createRoot(document.createElement("div"));
  await act(async () => {
    root?.render(
      withQueryClient(
        createElement(Writing, { mentions, onChoose: (mention) => chosen.push(mention) }),
      ),
    );
  });
  await settleQueries();

  return chosen;
}

async function chooseTyped(query: string): Promise<void> {
  await act(async () =>
    pickers?.mentionPicker.onTrigger({
      start: 0,
      query,
      rect: { left: 0, top: 0, bottom: 0 },
    }),
  );
  await settleQueries();
  act(() => {
    pickers?.mentionPicker.onKey(new KeyboardEvent("keydown", { key: "Enter" }));
  });
  await act(async () => pickers?.mentionPicker.onTrigger(undefined));
}

test("a mention can name the member's connected servers, their own servers, and a pasted task", async () => {
  const chosen = await writing(MENTIONS);

  await chooseTyped("linear");
  await chooseTyped("wiki");

  expect(chosen.map((mention) => mention.name)).toEqual(["Linear", "wiki"]);
  expect(pickers?.pasted("https://vespin.dev/ada/task/42")).toEqual({
    name: TASK.name,
    target: `https://vespin.dev/ada/task/${TASK.id}`,
  });
});

test("a surface without mentions leaves a pasted link as words", async () => {
  await writing(undefined);

  expect(pickers?.pasted("https://vespin.dev/ada/task/42")).toBeUndefined();
});
