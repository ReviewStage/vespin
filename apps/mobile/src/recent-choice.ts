/**
 * recent-choice.ts -- what the account picked last, kept among its view choices, newest first: a face picker's Recent faces or icons, a pick made before the account's choices are read held until they are.
 *
 * Note that a pick made while the account's read is still on its way is
 * held rather than written, then laid over the list the read answers,
 * because writing it at once would keep the pick alone and drop what the
 * account had picked before on every device, as the panel's own Recent
 * lays a pick over the account's list (`manager-face-recent.tsx`). The held
 * picks are kept for the app's life rather than by the picker that took
 * them, so a sheet put away before the read answers, as a Manager's
 * Settings is on Done, loses none: the next reader of the list to see the
 * read answered, such as the Tasks root's face picker, lays them over it.
 * They are held by the account that took them, so a sign-out and another
 * account's sign-in before the read answers never lays one account's pick
 * over another's list.
 */

import type { ViewChoiceKey, ViewChoiceValue } from "@repo/features/view-choice-wire";
import { Option } from "effect";
import { useEffect } from "react";
import { useViewChoice } from "./view-choices.js";

/** One item of a list view choice's value. */
type Item<Key extends ViewChoiceKey> =
  ViewChoiceValue<Key> extends readonly (infer One)[] ? One : never;

/** The picks taken before the account's read answered, oldest first, by the account that took them and the list they wait to join, kept for the app's life. */
const waiting = new Map<string, Map<ViewChoiceKey, unknown[]>>();

/** The list the account picked last, newest first, and the door that puts a pick at its head. */
export interface RecentChoice<Key extends ViewChoiceKey> {
  readonly recent: ViewChoiceValue<Key>;
  readonly keep: (picked: Item<Key>) => void;
}

/**
 * The account's list of `key`, `none` while it keeps none, and the door
 * that lays a pick over it with `add`, which a refusal says `refused` of;
 * a pick made before the account's read answers is held until it does.
 */
export function useRecentChoice<Key extends ViewChoiceKey>(
  key: Key,
  none: ViewChoiceValue<Key>,
  refused: string,
  add: (held: ViewChoiceValue<Key>, picked: Item<Key>) => ViewChoiceValue<Key>,
): RecentChoice<Key> {
  const { value, answered, accountId, choose } = useViewChoice(key, null, refused);
  const recent = Option.getOrElse(value, () => none);

  // Note that the picks held while the read was on its way are laid over the list it answered, oldest first, so the newest stands at the head.
  useEffect(() => {
    const lists = accountId === undefined ? undefined : waiting.get(accountId);
    const held = lists?.get(key);

    if (!answered || held === undefined) return;

    lists?.delete(key);
    // SAFETY: only `keep` for this key holds picks under it, each an item of its list.
    void choose((held as Item<Key>[]).reduce(add, recent));
  }, [answered, accountId, key, recent, choose, add]);

  const keep = (picked: Item<Key>) => {
    // Note that a pick with no account signed in has no list to join, so it is let go.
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
