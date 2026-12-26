import { deviceAgentCheckoutPaths } from "@repo/features/device-agent-wire";
import { actPortFor, type PlatformActProcedures, refuseUnlessPanel } from "@repo/host/act-port";
import { MAC_TERMINAL_ACT_KIND } from "@repo/host/contract";
import { Effect } from "effect";
import type { WebContents } from "electron";

type MacTerminalActKind = (typeof MAC_TERMINAL_ACT_KIND)[keyof typeof MAC_TERMINAL_ACT_KIND];

export interface MacTerminalActsDependencies {
  home: string;
  openInTerminal: (folder: string) => void;
  exists: (folder: string) => boolean;
}

const macTerminalPort = actPortFor<WebContents>();

export function macTerminalProcedures(
  dependencies: MacTerminalActsDependencies,
): Pick<PlatformActProcedures<WebContents>, MacTerminalActKind> {
  const { home, openInTerminal, exists } = dependencies;

  return {
    [MAC_TERMINAL_ACT_KIND.MAC_TERMINAL_LOCAL_AGENT]: macTerminalPort[
      MAC_TERMINAL_ACT_KIND.MAC_TERMINAL_LOCAL_AGENT
    ].effect(function* ({ input, context, errors }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

      const folder = deviceAgentCheckoutPaths(home, input.agentId, input.repository, true).find(
        exists,
      );

      if (folder === undefined) return yield* Effect.fail(errors.REFUSED());
      openInTerminal(folder);
    }),
  };
}
