import { jsonStateFile } from "@repo/device/node";
import { NO_ROLLOUTS, type Rollouts, rolloutsFrom } from "@repo/features/rollouts";
import { Duration, Effect, Stream } from "effect";
import type { DesktopConfig } from "./services/desktop-config";

const REFRESH_EVERY = Duration.hours(1);

type RolloutsHome = Pick<DesktopConfig, "stateRoot" | "report">;

function rolloutsFile({ stateRoot, report }: RolloutsHome) {
  return jsonStateFile<Rollouts>({
    directory: () => stateRoot,
    fileName: "rollouts.json",
    read: rolloutsFrom,
    write: (rollouts) => rollouts,
    report,
  });
}

export function rolloutsAtLaunch(
  config: RolloutsHome & Pick<DesktopConfig, "packaged" | "runMode" | "environment">,
): Rollouts {
  const named = config.packaged ? undefined : config.environment.APP_ROLLOUTS;

  if (named !== undefined) {
    return rolloutsFrom(Object.fromEntries(named.split(",").map((key) => [key.trim(), true])));
  }

  return (config.runMode.sendsNetwork ? rolloutsFile(config).read() : undefined) ?? NO_ROLLOUTS;
}

export const keepRollouts = Effect.fnUntraced(function* (
  config: RolloutsHome,
  accountIds: Stream.Stream<string | undefined>,
  read: Effect.Effect<Rollouts | undefined>,
) {
  const file = rolloutsFile(config);
  let keptFor: string | undefined;

  const refresh = Effect.map(read, (rollouts) => {
    if (rollouts !== undefined) file.update(() => rollouts);
  });

  yield* accountIds.pipe(
    Stream.changes,
    Stream.switchMap((accountId) => {
      if (keptFor !== undefined) file.update(() => NO_ROLLOUTS);
      keptFor = accountId;

      return accountId === undefined
        ? Stream.empty
        : Stream.mapEffect(Stream.tick(REFRESH_EVERY), () => refresh);
    }),
    Stream.runDrain,
  );
});
