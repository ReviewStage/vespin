import type { ViewChoiceKey, ViewChoiceValue } from "@repo/features/view-choice-wire";
import { Option } from "effect";
import { useEffect } from "react";
import { useViewChoice } from "./view-choices.js";

type Item<Key extends ViewChoiceKey> =
  ViewChoiceValue<Key> extends readonly (infer One)[] ? One : never;

const waiting = new Map<string, Map<ViewChoiceKey, unknown[]>>();

export interface RecentChoice<Key extends ViewChoiceKey> {
  readonly recent: ViewChoiceValue<Key>;
  readonly keep: (picked: Item<Key>) => void;
}

export function useRecentChoice<Key extends ViewChoiceKey>(
  key: Key,
  none: ViewChoiceValue<Key>,
  refused: string,
  add: (held: ViewChoiceValue<Key>, picked: Item<Key>) => ViewChoiceValue<Key>,
): RecentChoice<Key> {
  const { value, answered, accountId, choose } = useViewChoice(key, null, refused);
  const recent = Option.getOrElse(value, () => none);

  useEffect(() => {
    const lists = accountId === undefined ? undefined : waiting.get(accountId);
    const held = lists?.get(key);

    if (!answered || held === undefined) return;

    lists?.delete(key);
    // SAFETY: only `keep` for this key holds picks under it, each an item of its list.
    void choose((held as Item<Key>[]).reduce(add, recent));
  }, [answered, accountId, key, recent, choose, add]);

  const keep = (picked: Item<Key>) => {
    if (!answered) {
      if (accountId === undefined) return;

      const lists = waiting.get(accountId) ?? new Map<ViewChoiceKey, unknown[]>();

      lists.set(key, [...(lists.get(key) ?? []), picked]);
      waiting.set(accountId, lists);

      return;
    }

    void choose(add(recent, picked));
  };

  return { recent, keep };
}
