/**
 * device-folds.ts -- a fold (a group folded, a parent opened) as the phone keeps it: in its own `NSUserDefaults`, never on the account, as the panel's `useDeviceFold` keeps a window's.
 *
 * How a list stands folded belongs to the device it is read on, while a
 * view choice (a sort, a filter, a grouping) follows the member. Each fold
 * is kept as JSON, since a group with no repository is a null, which the
 * defaults cannot hold in a list, and held in memory for every screen
 * reading it, rather than read back from React Native's `Settings`, whose
 * copy of the defaults lags its own writes (`chosen-workspace.ts`). The
 * folds were the account's for a while, under their view choice's key, so
 * a phone that keeps none of one yet starts from the account's, once
 * (`useDeviceFold`), and reads and writes the account's no more.
 */

import {
  VIEW_CHOICE,
  type ViewChoiceKey,
  type ViewChoiceValue,
} from "@repo/features/view-choice-wire";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Option, Schema } from "effect";
import { useEffect } from "react";
import { Settings } from "react-native";
import { useViewChoice } from "./view-choices.js";

/** What a read of the account's fold says where it fails; the account is never written here, so it is never drawn. */
const FOLD_REFUSED = "Couldn't keep that fold.";

/** A fold as this phone keeps it: the account's key it was kept under before, the name it is kept under in the defaults, and its value as this launch holds it, none until one is kept. */
export interface DeviceFold<Key extends ViewChoiceKey> {
  readonly key: Key;
  readonly name: string;
  readonly schema: Schema.Codec<ViewChoiceValue<Key>, string>;
  readonly held: ReturnType<typeof heldValue<ViewChoiceValue<Key> | undefined>>;
}

/** A fold drawn, and the press that makes another over the fold standing as it is pressed. */
export type DeviceFoldControl<Value> = readonly [
  Value,
  (changed: (standing: Value) => Value) => void,
];

/** Keeps `value` as `fold`, in the defaults for the next launch and in memory for every screen reading it. */
function keepFold<Key extends ViewChoiceKey>(
  fold: DeviceFold<Key>,
  value: ViewChoiceValue<Key>,
): void {
  Settings.set({ [fold.name]: Schema.encodeSync(fold.schema)(value) });
  fold.held.set(value);
}

/** The fold `name` keeps in the defaults, once the account's `key`, read once a launch, as JSON or as an earlier build kept it: none where neither reads as a value of `key`'s. */
export function deviceFold<Key extends ViewChoiceKey>(key: Key, name: string): DeviceFold<Key> {
  const valueSchema: Schema.Codec<ViewChoiceValue<Key>, unknown> = VIEW_CHOICE[key].schema;
  const schema = Schema.fromJsonString(valueSchema);
  const stored: unknown = Settings.get(name);

  // Note that an earlier build kept some folds in the defaults as they are, before they were the account's, which reads as this phone's own until the next press keeps it as JSON.
  const kept = Option.orElse(Schema.decodeUnknownOption(schema)(stored), () =>
    Schema.decodeUnknownOption(valueSchema)(stored),
  );

  return { key, name, schema, held: heldValue(Option.getOrUndefined(kept)) };
}

/**
 * `fold` as this phone keeps it, `initial` where it keeps none, and the
 * press that makes another over the fold standing as it is pressed. Note
 * that a phone keeping none of it yet draws the account's meanwhile and,
 * once the account's choices are read, keeps that (or `initial`, where the
 * account keeps none) here, so nothing folded before folds left the
 * account stands open again; from then on the account's is neither read
 * nor written.
 */
export function useDeviceFold<Key extends ViewChoiceKey>(
  fold: DeviceFold<Key>,
  initial: ViewChoiceValue<Key>,
): DeviceFoldControl<ViewChoiceValue<Key>> {
  const onDevice = useHeldValue(fold.held);
  const unseeded = onDevice === undefined;
  const account = useViewChoice(fold.key, unseeded ? null : undefined, FOLD_REFUSED);
  const seed = unseeded ? Option.getOrUndefined(account.value) : undefined;
  const { answered } = account;

  useEffect(() => {
    if (!unseeded || !answered || fold.held.read() !== undefined) return;
    keepFold(fold, seed ?? initial);
  }, [unseeded, answered, seed, initial, fold]);

  const change = (changed: (standing: ViewChoiceValue<Key>) => ViewChoiceValue<Key>) =>
    keepFold(fold, changed(fold.held.read() ?? seed ?? initial));

  return [onDevice ?? seed ?? initial, change];
}
