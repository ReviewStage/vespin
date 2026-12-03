// uuid.ts -- the one statement of a UUID's text shape, in either case or in lower case.

/**
 * A UUID's hex groups, lower case, with no anchor and no capture group, for
 * a pattern that finds an id inside a longer text and keeps its own anchor
 * and context.
 */
export const UUID_HEX_SOURCE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * The pattern of a UUID's text in either case, whole-string. Note that its
 * source is what a JSON Schema `pattern` carries, so a model-facing schema
 * built from it stays byte-for-byte what it was.
 */
export const UUID_PATTERN = new RegExp(`^${UUID_HEX_SOURCE}$`, "iu");

/**
 * The pattern of a UUID's text in lower case only, whole-string, for an id a
 * link, a path, or a stored key spells: there two spellings of one id are two
 * addresses, so the app writes and reads only the lower-case one.
 */
export const LOWERCASE_UUID_PATTERN = new RegExp(`^${UUID_HEX_SOURCE}$`, "u");

/** Whether the text is a UUID, spelled in either case. */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** Whether the text is a UUID spelled in lower case, as the app writes one into a link or a path. */
export function isLowercaseUuid(value: string): boolean {
  return LOWERCASE_UUID_PATTERN.test(value);
}
