import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type KeptMacAppIcon,
  keepMacAppIcon,
  keepMacAppIconUnlessMoved,
  readMacAppIcon,
} from "@repo/database/models/mac-app-icon-store";
import { MAC_APP_ICON_STANDING } from "@repo/database/schemas/mac-app-icon";
import type { MacAppIconAnswer } from "@repo/features/host-wire";
import {
  MACHINE_COMMAND_KIND,
  type MachineCommandResult,
} from "@repo/features/machine-command-wire";
import { Clock, Duration, Effect, Option } from "effect";
import { askMacWithin } from "./machine-command.js";

const MAC_APP_ICON_SERVICE = {
  FRESH: {
    [MAC_APP_ICON_STANDING.DRAWN]: Duration.days(7),
    [MAC_APP_ICON_STANDING.MISSING]: Duration.days(1),
    [MAC_APP_ICON_STANDING.UNHEARD]: Duration.hours(1),
  },
  WAIT: Duration.seconds(8),
  TIMEOUT_SECONDS: 10,
} as const;

function answerOf(kept: Option.Option<KeptMacAppIcon>): MacAppIconAnswer {
  return Option.match(kept, {
    onNone: () => ({}),
    onSome: (icon) =>
      icon.standing === MAC_APP_ICON_STANDING.DRAWN ? { iconPng: icon.iconPng } : {},
  });
}

function fresh(kept: KeptMacAppIcon, now: number): boolean {
  return now - kept.readAt.getTime() < Duration.toMillis(MAC_APP_ICON_SERVICE.FRESH[kept.standing]);
}

function heardOf(result: Option.Option<MachineCommandResult>):
  | { readonly standing: typeof MAC_APP_ICON_STANDING.DRAWN; readonly iconPng: string }
  | {
      readonly standing:
        | typeof MAC_APP_ICON_STANDING.MISSING
        | typeof MAC_APP_ICON_STANDING.UNHEARD;
    } {
  if (Option.isNone(result) || !("appIcon" in result.value))
    return { standing: MAC_APP_ICON_STANDING.UNHEARD };

  const { iconPng } = result.value.appIcon;

  return iconPng === undefined
    ? { standing: MAC_APP_ICON_STANDING.MISSING }
    : { standing: MAC_APP_ICON_STANDING.DRAWN, iconPng };
}

export function macAppIconFor(
  userId: string,
  app: string,
): Effect.Effect<MacAppIconAnswer, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const kept = yield* readMacAppIcon(userId, app);
    const now = yield* Clock.currentTimeMillis;

    if (Option.isSome(kept) && fresh(kept.value, now)) return answerOf(kept);

    const result = yield* askMacWithin(
      userId,
      {
        id: randomUUID(),
        kind: MACHINE_COMMAND_KIND.APP_ICON,
        app,
        timeoutSeconds: MAC_APP_ICON_SERVICE.TIMEOUT_SECONDS,
      },
      MAC_APP_ICON_SERVICE.WAIT,
    );

    const heard = heardOf(result);

    if (heard.standing !== MAC_APP_ICON_STANDING.UNHEARD) {
      yield* keepMacAppIcon(userId, app, heard);

      return heard.standing === MAC_APP_ICON_STANDING.DRAWN ? { iconPng: heard.iconPng } : {};
    }

    const stale = Option.getOrUndefined(kept);
    const standing = stale?.standing === MAC_APP_ICON_STANDING.DRAWN ? stale : heard;
    yield* keepMacAppIconUnlessMoved(userId, app, standing, stale?.readAt);

    return answerOf(yield* readMacAppIcon(userId, app));
  });
}
