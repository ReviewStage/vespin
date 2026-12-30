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

async function firstFolder(paths: readonly string[]): Promise<string | undefined> {
  for (const path of paths) {
    const stats = await fs.promises.stat(path).catch(() => undefined);

    if (stats?.isDirectory()) return path;
  }

  return undefined;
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

      const folder = yield* Effect.promise(() => firstFolder(folders));

      if (folder === undefined) return yield* Effect.fail(errors.REFUSED());
      openInTerminal(folder);
    }),
  };
}
