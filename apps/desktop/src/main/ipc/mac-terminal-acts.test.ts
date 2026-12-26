import assert from "node:assert/strict";
import type { ActSender } from "@repo/host/act-port";
import { testActPort } from "@repo/host/act-port/testing";
import { MAC_TERMINAL_ACT_KIND } from "@repo/host/contract";
import type { WebContents } from "electron";
import { it } from "vitest";
import { macTerminalProcedures } from "./mac-terminal-acts";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";
const FOLDER = `/Users/ada/.vespin/agents/${AGENT_ID}`;

// SAFETY: the act reads only whether its sender is a panel, never the window itself.
const PANEL: ActSender<WebContents> = { sender: {} as WebContents, panel: true };

it("Terminal opens where the agent starts, and in its old worktree where it names no folder", async (t) => {
  const opened: string[] = [];

  const port = testActPort<WebContents>(
    macTerminalProcedures({
      home: "/Users/ada",
      openInTerminal: (folder) => opened.push(folder),
      exists: () => true,
    }),
  );

  t.onTestFinished(() => port.close());

  const press = (named: { readonly cwd?: string }) =>
    port.call(PANEL, MAC_TERMINAL_ACT_KIND.MAC_TERMINAL_LOCAL_AGENT, {
      agentId: AGENT_ID,
      ...named,
    });

  await press({ cwd: FOLDER });
  await press({});

  assert.deepEqual(opened, [FOLDER, `${FOLDER}/repository`]);
});
