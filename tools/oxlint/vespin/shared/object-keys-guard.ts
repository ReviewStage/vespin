export const OBJECT_KEYS_GUARD_RULE = "vespin/no-object-keys-cast";

const OBJECT_KEYS_CALL = "Object.keys(";

export function namesObjectKeys(text: string): boolean {
  return text.includes(OBJECT_KEYS_CALL);
}
