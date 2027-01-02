// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { TaskSummary } from "@repo/features/task-wire";
import { IDLE_TASKS_VIEW, type TasksView } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { landDrawn } from "@repo/ui/markdown-load";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { PanelHostData } from "./host-data.js";
import {
  type LinkDrawer,
  MARKDOWN_MARK,
  type MarkdownEdit,
  MarkdownMessage,
} from "./markdown-message.js";
import { mentionLinkDrawer } from "./tasks/mention-chip.js";
import {
  fakeActPort,
  fakeActPortCalls,
  fakeAppBridge,
  fakeAppBridgeCalls,
} from "./testing/app-bridge.js";
import { stateWith } from "./testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "./testing/copy-feedback.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

function numbered(number: number, name = `Task ${number}`): TaskSummary {
  return {
    id: `0a0b0c0d-1e2f-4a3b-8c4d-${String(number).padStart(12, "0")}`,
    workspaceId: "workspace-stage",
    name,
    number,
    createdAt: 1,
    updatedAt: 1,
    repository: null,
  };
}

const STAGE: TasksView["workspaces"][number] = {
  id: "workspace-stage",
  slug: "stage",
  name: "Stage",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
  experiments: [],
};

const CHIPS = mentionLinkDrawer({
  holder: undefined,
  place: { workspace: "stage", repository: null },
  anchors: new Set<string>(),
  onOpenTask: () => undefined,
  onOpenFile: undefined,
});

async function drawnMessage(words: string, listed: readonly TaskSummary[], edit?: MarkdownEdit) {
  await landDrawn();
  fakeAppBridge(fakeAppBridgeCalls());
  fakeActPort(fakeActPortCalls());
  writeAppState(stateWith({}, { tasks: { ...IDLE_TASKS_VIEW, workspaces: [STAGE] } }));
  const following = taskListFollowing();
  let version = 0;
  let linked: string[] = [];

  const lay = (tasks: readonly TaskSummary[]) => {
    version += 1;
    following.write(version, { tasks });
  };

  const link: LinkDrawer = (href, label, at) => {
    linked.push(label);

    return CHIPS(href, label, at);
  };

  lay(listed);
  const host = document.createElement("div");
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(PanelHostData, {
          client: testQueryClientNow(),
          taskList: following.collections,
          children: createElement(MarkdownMessage, { words, link, edit }),
        }),
      ),
    ),
  );
  await settleQueries();

  return {
    text: () => host.textContent,
    links: () =>
      Array.from(host.querySelectorAll("a, [data-mention-ref]"), (link) => link.textContent),
    lay: async (tasks: readonly TaskSummary[]): Promise<readonly string[]> => {
      linked = [];
      act(() => lay(tasks));
      await settleQueries();

      return linked;
    },
  };
}

test("a key becomes a link once its task is known, and a task no message names redraws nothing", async () => {
  const message = await drawnMessage(
    "Follows STAG-7, STAG\\-8 and _STAG-9_, from [the notes](https://example.com).",
    [numbered(7)],
  );

  assert.deepEqual(await message.lay([numbered(7), numbered(1)]), []);
  assert.deepEqual(await message.lay([numbered(7), numbered(8), numbered(9)]), [
    "STAG-8",
    "STAG-9",
  ]);
  assert.deepEqual(message.links(), ["STAG-7", "STAG-8", "STAG-9"]);
});

test("a renamed task is drawn under its new name where a message names it", async () => {
  const task = numbered(7, "Invite links");

  const message = await drawnMessage(
    `Follows [@Invite links](https://vespin.dev/stage/task/${task.id}) and STAG-7.`,
    [task],
  );

  assert.deepEqual(message.links(), ["Invite links", "STAG-7"]);
  await message.lay([{ ...task, name: "Invite codes" }]);
  assert.deepEqual(message.links(), ["Invite codes", "STAG-7"]);
});

test("a deleted task's key stops being a link", async () => {
  const message = await drawnMessage("Follows STAG-7 and STAG-8.", [numbered(7), numbered(8)]);

  await message.lay([numbered(8)]);
  assert.deepEqual(message.links(), ["STAG-8"]);
  assert.equal(message.text(), "Follows STAG-7 and STAG-8.");
});

test("a key is read from the drawn words: one written with an entity links, and one an edit cuts links its first half", async () => {
  const listed = [numbered(1), numbered(12)];
  const written = await drawnMessage("Follows STAG&#45;12.", listed);
  const words = "Follows STAG-12.";

  const cut = await drawnMessage(words, listed, {
    marks: [{ from: words.indexOf("2"), to: words.indexOf("."), kind: MARKDOWN_MARK.DELETED }],
  });

  assert.deepEqual(written.links(), ["STAG-12"]);
  assert.deepEqual(cut.links(), ["STAG-1"]);
  assert.equal(cut.text(), words);
});
