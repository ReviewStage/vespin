import fs from "node:fs";
import { deviceAgentCheckoutPaths } from "@repo/features/device-agent-wire";
import { actPortFor, type PlatformActProcedures, refuseUnlessPanel } from "@repo/host/act-port";
import { MAC_TERMINAL_ACT_KIND } from "@repo/host/contract";
import { Effect } from "effect";
import type { WebContents } from "electron";

type MacTerminalActKind = (typeof MAC_TERMINAL_ACT_KIND)[keyof typeof MAC_TERMINAL_ACT_KIND];

export interface MacTerminalActsDependencies {
  home: string;
  openInTerminal: (folder: string) => void;
}

function isFolder(path: string): boolean {
  return fs.statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
}

const macTerminalPort = actPortFor<WebContents>();

export function macTerminalProcedures(
  dependencies: MacTerminalActsDependencies,
): Pick<PlatformActProcedures<WebContents>, MacTerminalActKind> {
  const { home, openInTerminal } = dependencies;

  return {
    [MAC_TERMINAL_ACT_KIND.MAC_TERMINAL_LOCAL_AGENT]: macTerminalPort[
      MAC_TERMINAL_ACT_KIND.MAC_TERMINAL_LOCAL_AGENT
    ].effect(function* ({ input, context, errors }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

      const folders =
        input.cwd === undefined
          ? deviceAgentCheckoutPaths(home, input.agentId, input.repository, true)
          : [input.cwd];

      const folder = folders.find(isFolder);

      if (folder === undefined) return yield* Effect.fail(errors.REFUSED());
      openInTerminal(folder);
    }),
  };
}
