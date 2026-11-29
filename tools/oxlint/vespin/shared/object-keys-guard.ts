/**
 * object-keys-guard.ts -- what the `no-object-keys-cast` rule reads: a cast
 * of `Object.keys`'s answer to the object's own keys. Effect's `Record.keys`
 * answers a record's keys and `Struct.keys` a struct's, each typed as that
 * object's keys, so no cast is needed and none is written. The rule started
 * clean, so it takes no baseline.
 */
export const OBJECT_KEYS_GUARD_RULE = "vespin/no-object-keys-cast";

/** The call whose answer the rule refuses to see cast. */
export const OBJECT_KEYS_CALL = "Object.keys(";

/** Whether a file's text calls `Object.keys`: the only file the rule could refuse, so the only one with anything to silence. */
export function namesObjectKeys(text: string): boolean {
  return text.includes(OBJECT_KEYS_CALL);
}
