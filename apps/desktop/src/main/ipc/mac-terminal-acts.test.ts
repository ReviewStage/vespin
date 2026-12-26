import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ActSender } from "@repo/host/act-port";
import { testActPort } from "@repo/host/act-port/testing";
import { MAC_TERMINAL_ACT_KIND } from "@repo/host/contract";
import { temporaryDirectory } from "@repo/wire/testing";
import type { WebContents } from "electron";
import { it } from "vitest";
import { macTerminalProcedures } from "./mac-terminal-acts";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";

// SAFETY: the act reads only whether its sender is a panel, never the window itself.
const PANEL: ActSender<WebContents> = { sender: {} as WebContents, panel: true };

it("Terminal opens where the agent starts, or in its old worktree where it names no folder, and never opens a file", async (t) => {
  const home = await temporaryDirectory(t, "mac-terminal-");
  const folder = join(home, ".vespin/agents", AGENT_ID);
  const worktree = join(folder, "repository");
  const file = join(folder, "run.command");
  mkdirSync(worktree, { recursive: true });
  writeFileSync(file, "");
  const opened: string[] = [];

  const port = testActPort<WebContents>(
    macTerminalProcedures({ home, openInTerminal: (path) => opened.push(path) }),
  );

  t.onTestFinished(() => port.close());

  const press = (named: { readonly cwd?: string }) =>
    port.call(PANEL, MAC_TERMINAL_ACT_KIND.MAC_TERMINAL_LOCAL_AGENT, {
      agentId: AGENT_ID,
      ...named,
    });

  await press({ cwd: folder });
  await press({});
  assert.ok("refused" in (await press({ cwd: file })));

  assert.deepEqual(opened, [folder, worktree]);
});
