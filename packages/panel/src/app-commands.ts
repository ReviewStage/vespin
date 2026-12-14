import {
  APP_COMMAND,
  APP_SHORTCUTS,
  type AppCommand,
  type AppShortcut,
  commandForKey,
  KEYED_COMMANDS,
  type KeyedCommand,
  shortcutEditsText,
  shortcutLayered,
  shortcutSwitching,
} from "@repo/settings/shortcuts";
import { useKeptShown, whileKeptShown } from "@repo/ui";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef } from "react";
import { appPlatform } from "./app-platform.js";
import { appStateIn, selectCapability } from "./use-app-state.js";

export const COMMAND_REACH = {
  EVERY_WAY: "every-way",
  NOT_SWIPED: "not-swiped",
} as const;

export type CommandReach = (typeof COMMAND_REACH)[keyof typeof COMMAND_REACH];

export const COMMAND_WAY = {
  PRESSED: "pressed",
  SWIPED: "swiped",
} as const;

export type CommandWay = (typeof COMMAND_WAY)[keyof typeof COMMAND_WAY];

type CommandRun = {
  current: () => void;
  over: { current: (() => boolean) | undefined };
  reach: CommandReach;
};

function standingOffers(command: AppCommand): readonly CommandRun[] {
  return offers.get(command) ?? [];
}

const offers = new Map<AppCommand, CommandRun[]>();

const HELD_UNDER_OVERLAY: ReadonlySet<AppCommand> = new Set([
  APP_COMMAND.BACK,
  APP_COMMAND.FORWARD,
  APP_COMMAND.NEXT_RECENT_TAB,
  APP_COMMAND.PREVIOUS_RECENT_TAB,
]);

const offersHeard = new Set<(commands: readonly AppCommand[]) => void>();

let offersTellingDue = false;

function offersChanged(): void {
  if (offersTellingDue || offersHeard.size === 0) return;
  offersTellingDue = true;
  queueMicrotask(() => {
    offersTellingDue = false;
    const commands = offeredCommands();

    for (const hear of offersHeard) hear(commands);
  });
}

function offeredCommands(): readonly AppCommand[] {
  return [...offers.keys()].filter((command) => standingOffers(command).length > 0).toSorted();
}

let overlaysStanding = 0;

export function overlayHoldsKeyboard(): boolean {
  return overlaysStanding > 0 || document.querySelector('[aria-modal="true"]') !== null;
}

const KEYED: readonly KeyedCommand[] = KEYED_COMMANDS.filter((command) => {
  const { chord } = APP_SHORTCUTS[command];

  return !shortcutLayered(chord) && !shortcutSwitching(chord);
});

function platformCarries(client: QueryClient, command: KeyedCommand): boolean {
  const { capability }: AppShortcut = APP_SHORTCUTS[command];

  if (capability === undefined) return true;
  const state = appStateIn(client);

  return state !== undefined && selectCapability(capability)(state);
}

function typingInto(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  return target.isContentEditable || target.matches("input, textarea, select");
}

function answeringOffer(command: AppCommand): CommandRun | undefined {
  const held = standingOffers(command);

  return (
    held.findLast((offer) => offer.over.current?.() === true) ??
    held.findLast((offer) => offer.over.current === undefined) ??
    held.at(-1)
  );
}

export function runAppCommand(command: AppCommand, way: CommandWay = COMMAND_WAY.PRESSED): boolean {
  const offer = answeringOffer(command);

  if (offer === undefined) return false;

  if (way === COMMAND_WAY.SWIPED && offer.reach === COMMAND_REACH.NOT_SWIPED) return true;
  offer.current();

  return true;
}

export function appCommandOffered(command: AppCommand): boolean {
  return standingOffers(command).length > 0;
}

export const FOCUSED_OFFER = (): boolean => true;

export function useAppCommand(
  command: AppCommand,
  run: (() => void) | undefined,
  over?: () => boolean,
  reach: CommandReach = COMMAND_REACH.EVERY_WAY,
): void {
  const latest = useRef(run);
  const latestOver = useRef(over);
  useLayoutEffect(() => {
    latest.current = run;
    latestOver.current = over;
  });
  const shown = useKeptShown();
  const offered = run !== undefined;
  useEffect(() => {
    if (!offered) return undefined;

    return whileKeptShown(shown, () => {
      const offer: CommandRun = { current: () => latest.current?.(), over: latestOver, reach };
      offers.set(command, [...(offers.get(command) ?? []), offer]);
      offersChanged();

      return () => {
        offers.set(
          command,
          (offers.get(command) ?? []).filter((held) => held !== offer),
        );
        offersChanged();
      };
    });
  }, [command, offered, shown, reach]);
}

export function useOverlayHold(standing: boolean): void {
  useEffect(() => {
    if (!standing) return;
    overlaysStanding += 1;

    return () => {
      overlaysStanding -= 1;
    };
  }, [standing]);
}

export function useAppKeymap(enabled: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;

    const handleKey = (event: KeyboardEvent) => {
      const command =
        commandForKey(
          KEYED.filter((each) => (offers.get(each)?.length ?? 0) > 0),
          event,
        ) ?? commandForKey(KEYED, event);

      if (command === undefined) return;

      if (shortcutEditsText(APP_SHORTCUTS[command].chord) && typingInto(event.target)) return;

      if (!event.repeat && standingOffers(command).length === 0) return;

      if (
        event.repeat &&
        standingOffers(command).length === 0 &&
        !platformCarries(queryClient, command)
      )
        return;
      event.preventDefault();

      if (!event.repeat) runAppCommand(command);
    };

    window.addEventListener("keydown", handleKey);

    return () => window.removeEventListener("keydown", handleKey);
  }, [enabled, queryClient]);
}

export function useMenuOffers(): void {
  useEffect(() => {
    const tell = appPlatform().menuOffers;

    if (tell === undefined) return;
    let told: string | undefined;

    const hear = (commands: readonly AppCommand[]) => {
      const joined = commands.join();

      if (joined === told) return;
      told = joined;
      tell(commands);
    };

    offersHeard.add(hear);
    offersChanged();

    return () => {
      offersHeard.delete(hear);
    };
  }, []);
}

export function useMenuCommands(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;

    const hear = (way: CommandWay) => (command: AppCommand) => {
      if (HELD_UNDER_OVERLAY.has(command) && overlayHoldsKeyboard()) return;
      runAppCommand(command, way);
    };

    const platform = appPlatform();
    const menu = platform.onMenuCommand(hear(COMMAND_WAY.PRESSED));
    const swipes = platform.onSwipeCommand(hear(COMMAND_WAY.SWIPED));

    return () => {
      menu();
      swipes();
    };
  }, [enabled]);
}
