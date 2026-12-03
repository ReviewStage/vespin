import { actPortFor, type PlatformActProcedures, refuseUnlessPanel } from "@repo/host/act-port";
import { MAC_APP_ACT_KIND } from "@repo/host/contract";
import { Effect } from "effect";
import type { WebContents } from "electron";

type MacAppActKind = (typeof MAC_APP_ACT_KIND)[keyof typeof MAC_APP_ACT_KIND];

export interface MacAppActsDependencies {
  showApp: (bundleId: string) => Promise<void>;
}

const macAppPort = actPortFor<WebContents>();

export function macAppProcedures(
  dependencies: MacAppActsDependencies,
): Pick<PlatformActProcedures<WebContents>, MacAppActKind> {
  const { showApp } = dependencies;

  return {
    [MAC_APP_ACT_KIND.MAC_APP_SHOW]: macAppPort[MAC_APP_ACT_KIND.MAC_APP_SHOW].effect(function* ({
      input,
      context,
      errors,
    }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
      yield* Effect.tryPromise({
        try: () => showApp(input.bundleId),
        catch: () => errors.REFUSED(),
      });
    }),
  };
}
