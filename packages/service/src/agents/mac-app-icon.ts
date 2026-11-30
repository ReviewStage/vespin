/**
 * mac-app-icon.ts -- an app's icon for a reader off the Mac, by its bundle id: as the reader's own Macs last answered for it, asked of one of them where nothing fresh is kept.
 *
 * A chip that names an app on a Mac draws the app's own icon, and a reader
 * off the Mac, on the web or the phone, has no Mac to draw it from. So the
 * service keeps what the account's own Macs answered for each app
 * (`@repo/database/models/mac-app-icon-store`), and asks one of them for the
 * one app where nothing fresh is kept: a command of its own kind
 * (`MACHINE_COMMAND_KIND.APP_ICON`), which a Mac answers through its
 * computer-use helper, asking nothing and launching nothing, and which only
 * a Mac whose read names that kind is handed. So an older Mac, a host with
 * no helper, or a Mac with apps off for agents never answers it, and the
 * ask goes unheard, as it does where no Mac of the account listens at all.
 *
 * What a Mac answered stands for a while, by how sure it is: an icon a
 * week, that the Mac holds no such app a day, and an ask no Mac answered an
 * hour, so an older Mac is not asked on every chip and a Mac that comes to
 * answer is asked again soon. An icon past its week is still answered while
 * a newer one is asked for, and stands another week where none answers.
 * Note that the account's own Macs alone are asked, and their answers kept
 * for the account alone, so one member's Mac never draws what another sees.
 */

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
  /** How long a Mac's answer stands before it is asked again, by what it answered. */
  FRESH: {
    [MAC_APP_ICON_STANDING.DRAWN]: Duration.days(7),
    [MAC_APP_ICON_STANDING.MISSING]: Duration.days(1),
    [MAC_APP_ICON_STANDING.UNHEARD]: Duration.hours(1),
  },
  /** How long a read waits for a Mac to answer: a listening Mac claims within a poll, and its helper draws an icon in well under a second. */
  WAIT: Duration.seconds(8),
  /** How long the Mac may take over it, as the command's own timeout. */
  TIMEOUT_SECONDS: 10,
} as const;

/** A kept answer as the reader is told it: the icon where a Mac drew one, nothing otherwise. */
function answerOf(kept: Option.Option<KeptMacAppIcon>): MacAppIconAnswer {
  return Option.match(kept, {
    onNone: () => ({}),
    onSome: (icon) =>
      icon.standing === MAC_APP_ICON_STANDING.DRAWN ? { iconPng: icon.iconPng } : {},
  });
}

/** Whether a kept answer still stands at `now`. */
function fresh(kept: KeptMacAppIcon, now: number): boolean {
  return now - kept.readAt.getTime() < Duration.toMillis(MAC_APP_ICON_SERVICE.FRESH[kept.standing]);
}

/** What a Mac's word on the app comes to: the icon it drew, that it holds no such app, or, for any other word or none, nothing heard. */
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

/**
 * The app's icon for the account's reader: as kept where it still stands,
 * else as one of the account's own Macs answers now, which is kept. Note
 * that an icon kept past its week is answered, and kept a week more, where
 * no Mac answers, since an app's icon seldom changes and a stale one is
 * truer than an app's glyph.
 */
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

    // Note that no answer is kept only over the row this read found, since another read's Mac may have answered meanwhile, and what is kept then is answered.
    const stale = Option.getOrUndefined(kept);
    const standing = stale?.standing === MAC_APP_ICON_STANDING.DRAWN ? stale : heard;
    yield* keepMacAppIconUnlessMoved(userId, app, standing, stale?.readAt);

    return answerOf(yield* readMacAppIcon(userId, app));
  });
}
