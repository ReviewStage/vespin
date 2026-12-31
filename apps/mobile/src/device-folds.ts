import {
  VIEW_CHOICE,
  type ViewChoiceKey,
  type ViewChoiceValue,
} from "@repo/features/view-choice-wire";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Option, Schema } from "effect";
import { useCallback, useEffect } from "react";
import { Settings } from "react-native";
import { useViewChoice } from "./view-choices.js";

const FOLD_REFUSED = "Couldn't keep that fold.";

export interface DeviceFold<Key extends ViewChoiceKey> {
  readonly key: Key;
  readonly name: string;
  readonly schema: Schema.Codec<ViewChoiceValue<Key>, string>;
  readonly held: ReturnType<typeof heldValue<ViewChoiceValue<Key> | undefined>>;
}

export type DeviceFoldControl<Value> = readonly [
  Value,
  (changed: (standing: Value) => Value) => void,
];

function keepFold<Key extends ViewChoiceKey>(
  fold: DeviceFold<Key>,
  value: ViewChoiceValue<Key>,
): void {
  Settings.set({ [fold.name]: Schema.encodeSync(fold.schema)(value) });
  fold.held.set(value);
}

export function deviceFold<Key extends ViewChoiceKey>(key: Key, name: string): DeviceFold<Key> {
  const valueSchema: Schema.Codec<ViewChoiceValue<Key>, unknown> = VIEW_CHOICE[key].schema;
  const schema = Schema.fromJsonString(valueSchema);
  const stored: unknown = Settings.get(name);

  const kept = Option.orElse(Schema.decodeUnknownOption(schema)(stored), () =>
    Schema.decodeUnknownOption(valueSchema)(stored),
  );

  return { key, name, schema, held: heldValue(Option.getOrUndefined(kept)) };
}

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

  const change = useCallback(
    (changed: (standing: ViewChoiceValue<Key>) => ViewChoiceValue<Key>) =>
      keepFold(fold, changed(fold.held.read() ?? seed ?? initial)),
    [fold, seed, initial],
  );

  return [onDevice ?? seed ?? initial, change];
}
