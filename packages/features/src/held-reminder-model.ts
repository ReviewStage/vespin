import type { MessageReminder } from "./inbox-feed-model.js";

export interface HeldReminders {
  readonly held: (
    key: string,
    ready: boolean,
    fresh: MessageReminder | undefined,
    standing: boolean,
  ) => MessageReminder | undefined;
  readonly letGo: (key: string) => void;
}

export function heldReminders(): HeldReminders {
  const kept = new Map<string, MessageReminder>();

  return {
    held: (key, ready, fresh, standing) => {
      if (fresh?.due === true && ready) kept.set(key, fresh);
      else if (fresh !== undefined || standing) kept.delete(key);

      return fresh === undefined && !standing ? kept.get(key) : undefined;
    },
    letGo: (key) => {
      kept.delete(key);
    },
  };
}
