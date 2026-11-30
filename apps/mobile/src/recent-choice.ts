/**
 * recent-choice.ts -- what the account picked last, kept among its view choices, newest first: a face picker's Recent faces or icons, a pick made before the account's choices are read held until they are.
 *
 * Note that a pick made while the account's read is still on its way is
 * held rather than written, then laid over the list the read answers,
 * because writing it at once would keep the pick alone and drop what the
 * account had picked before on every device, as the panel's own Recent
 * lays a pick over the account's list (`manager-face-recent.tsx`).
 */

import type { ViewChoiceKey, ViewChoiceValue } from "@repo/features/view-choice-wire";
import { Option } from "effect";
import { useEffect, useRef } from "react";
import { useViewChoice } from "./view-choices.js";

/** One item of a list view choice's value. */
type Item<Key extends ViewChoiceKey> =
  ViewChoiceValue<Key> extends readonly (infer One)[] ? One : never;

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
  const { value, answered, choose } = useViewChoice(key, null, refused);
  const recent = Option.getOrElse(value, () => none);
  const waiting = useRef<Item<Key>[]>([]);

  // Note that the picks held while the read was on its way are laid over the list it answered, oldest first, so the newest stands at the head.
  useEffect(() => {
    if (!answered || waiting.current.length === 0) return;

    const held = waiting.current;

    waiting.current = [];
    void choose(held.reduce(add, recent));
  }, [answered, recent, choose, add]);

  const keep = (picked: Item<Key>) => {
    if (!answered) {
      waiting.current.push(picked);

      return;
    }

    void choose(add(recent, picked));
  };

  return { recent, keep };
}
