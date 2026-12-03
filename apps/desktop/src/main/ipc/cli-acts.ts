import { actPortFor, type PlatformActProcedures, refuseUnlessPanel } from "@repo/host/act-port";
import { CLI_ACT_KIND, type CliInstallAnswer } from "@repo/host/contract";
import type { Effect } from "effect";
import type { WebContents } from "electron";

type CliActKind = (typeof CLI_ACT_KIND)[keyof typeof CLI_ACT_KIND];

export interface CliActsDependencies {
  install: () => Effect.Effect<CliInstallAnswer>;
}

const cliPort = actPortFor<WebContents>();

export function cliProcedures(
  dependencies: CliActsDependencies,
): Pick<PlatformActProcedures<WebContents>, CliActKind> {
  const { install } = dependencies;

  return {
    [CLI_ACT_KIND.CLI_INSTALL]: cliPort[CLI_ACT_KIND.CLI_INSTALL].effect(function* ({
      context,
      errors,
    }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

      return yield* install();
    }),
  };
}
