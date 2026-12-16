import { type AppCommand, isAppCommand } from "@repo/settings/shortcuts";
import { Schema } from "effect";
import { useSyncExternalStore } from "react";
import { readKept, writeKept } from "../kept-storage.js";
import { TIP_COMMANDS } from "./tips.js";

const LOGGED_COMMANDS: ReadonlySet<AppCommand> = new Set(Object.values(TIP_COMMANDS).flat());

const KEPT = {
  name: "app.tipCommandsRun",
  schema: Schema.fromJsonString(Schema.Array(Schema.String)),
} as const;

const NONE: ReadonlySet<AppCommand> = new Set();

let held: ReadonlySet<AppCommand> | undefined;

const heard = new Set<() => void>();

function commandsRunNow(): ReadonlySet<AppCommand> {
  held ??= new Set(readKept(KEPT.name, KEPT.schema, []).filter(isAppCommand));

  return held;
}

export function noteCommandRun(command: AppCommand): void {
  if (!LOGGED_COMMANDS.has(command)) return;
  const run = commandsRunNow();

  if (run.has(command)) return;
  held = new Set([...run, command]);
  writeKept(KEPT.name, KEPT.schema, [...held]);

  for (const hear of heard) hear();
}

function listen(changed: () => void): () => void {
  heard.add(changed);

  return () => {
    heard.delete(changed);
  };
}

export function useCommandsRun(): ReadonlySet<AppCommand> {
  return useSyncExternalStore(listen, commandsRunNow, () => NONE);
}
