import { Schema } from "effect";
import { Settings } from "react-native";

const INBOX_THREADS_KEPT_KEY = "inboxThreadsKept";

const isCount = Schema.is(Schema.Number);

export function noteInboxThreadsKept(count: number): void {
  Settings.set({ [INBOX_THREADS_KEPT_KEY]: count });
}

export function inboxThreadsKept(): number | undefined {
  const kept: unknown = Settings.get(INBOX_THREADS_KEPT_KEY);

  return isCount(kept) ? kept : undefined;
}
