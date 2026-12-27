import type { HistoryLocation } from "@tanstack/react-router";

type EntryState = HistoryLocation["state"];

const ENTRY_KEY = "__TSR_key" satisfies keyof EntryState;
const ENTRY_INDEX = "__TSR_index" satisfies keyof EntryState;

export const ROUTER_STATE_KEYS = [
  "key",
  ENTRY_KEY,
  ENTRY_INDEX,
  "__hashScrollIntoViewOptions",
] as const;

export const FIRST_ENTRY_STATE: EntryState = { [ENTRY_INDEX]: 0 };

export function entryKeyOf({ state, href }: HistoryLocation): string {
  return state[ENTRY_KEY] ?? href;
}

export function sameEntryIndex(one: HistoryLocation, other: HistoryLocation): boolean {
  return one.state[ENTRY_INDEX] === other.state[ENTRY_INDEX];
}
