import { PUSH } from "@repo/host/contract";
import { APP_COMMAND, type AppCommand } from "@repo/settings/shortcuts";
import type { Event, WebContents } from "electron";
import { windowPushes } from "./window-pushes";

const SWIPE_COMMANDS: ReadonlyMap<string, AppCommand> = new Map([
  ["left", APP_COMMAND.BACK],
  ["right", APP_COMMAND.FORWARD],
]);

interface SwipedWindow {
  on(event: "swipe", listener: (event: Event, direction: string) => void): this;
  readonly webContents: WebContents;
}

export function followSwipes(window: SwipedWindow): void {
  window.on("swipe", (_event, direction) => {
    const command = SWIPE_COMMANDS.get(direction);

    if (command !== undefined) windowPushes.push(window.webContents, PUSH.SWIPE_COMMAND, command);
  });
}
